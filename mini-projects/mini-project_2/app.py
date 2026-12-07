import json
import os
import random
import re
import threading
import time
import uuid
from datetime import date, datetime, timedelta

from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request
from pymongo import MongoClient
from pymongo.errors import PyMongoError


from bots import VOICES, generate_all_waves, make_handle, random_location

load_dotenv()  # reads MONGO_URI from a local .env file (never commit that file)

app = Flask(__name__)

DATA_FILE = "data/swarms.json"   # always written: the Mini Project One JSON output + a backup
SEED_FILE = "data/seed_swarms.json"
lock = threading.Lock()

MONGO_URI = os.environ.get("MONGO_URI")
MONGO_DB = os.environ.get("MONGO_DB", "daily_panderer")

DAILY_CLAIMS = [
    "The moon is closing early this week",
    "Pigeons have been reporting to the government for years",
    "Your toaster knows what you did last summer",
    "Tuesday has been cancelled due to a clerical error",
    "Scientists found that clouds are just very slow screens",
    "Fog is a secret plan to hide the mountains",
    "The ocean is only 40 percent full and nobody will say why",
]


# ---------- JSON file (backup + fallback) ----------

def load_data():
    try:
        with open(DATA_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return {"swarms": []}


def save_data(data):
    # Write to a temp file, then swap it in, so a crash can't corrupt the JSON.
    tmp = DATA_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    os.replace(tmp, DATA_FILE)


# ---------- MongoDB ----------

_client = None
_indexed = False
_retry_after = 0.0   # if Mongo fails, skip it for a while instead of waiting on every request


def mark_down(err):
    global _retry_after
    print("MongoDB unavailable, using the JSON file for 30s:", err)
    _retry_after = time.time() + 30


def collection():
    """Return the swarms collection, or None if Mongo isn't configured / reachable."""
    global _client, _indexed
    if not MONGO_URI or time.time() < _retry_after:
        return None
    try:
        if _client is None:
            _client = MongoClient(MONGO_URI, serverSelectionTimeoutMS=3000)
        col = _client[MONGO_DB]["swarms"]
        if not _indexed:
            col.create_index("id", unique=True)
            col.create_index("created_at")
            _indexed = True
        return col
    except Exception as e:      # bad URI, missing dnspython, auth, network...
        mark_down(e)
        return None


def insert_swarm(swarm):
    col = collection()
    if col is not None:
        try:
            col.insert_one(dict(swarm))  # copy: pymongo adds an _id to what it is given
        except PyMongoError as e:
            mark_down(e)
    data = load_data()                   # JSON copy is always kept too
    data["swarms"].append(swarm)
    save_data(data)


def has_daily(day_iso):
    col = collection()
    if col is not None:
        try:
            return col.count_documents({"daily_date": day_iso}, limit=1) > 0
        except PyMongoError as e:
            mark_down(e)
    return any(s.get("daily_date") == day_iso for s in load_data()["swarms"])


# ---------- client-driven queries ----------
# The page sends ?voice=...&q=...&since_hours=... and these become a Mongo query.
# Every value is whitelisted, escaped, or converted to a number first, so nothing
# the client sends can inject a query operator.

def read_filters():
    voice = request.args.get("voice", "").strip().lower()
    if voice not in VOICES:
        voice = ""
    q = request.args.get("q", "").strip()[:50]
    since = request.args.get("since_hours", type=float)
    return {
        "voice": voice,
        "q": q,
        "since_hours": since if since and since > 0 else None,
    }


def mongo_query(f):
    query = {}
    if f["since_hours"]:
        cutoff = datetime.now() - timedelta(hours=f["since_hours"])
        query["created_at"] = {"$gte": cutoff.isoformat(timespec="seconds")}
    if f["q"]:
        query["original.text"] = {"$regex": re.escape(f["q"]), "$options": "i"}
    if f["voice"]:
        query["bots.voice"] = f["voice"]
    return query


def matches(swarm, f):
    """Same filters in plain Python, for when we fall back to the JSON file."""
    if f["since_hours"]:
        cutoff = datetime.now() - timedelta(hours=f["since_hours"])
        if swarm.get("created_at", "") < cutoff.isoformat(timespec="seconds"):
            return False
    if f["q"] and f["q"].lower() not in swarm["original"]["text"].lower():
        return False
    if f["voice"] and not any(b.get("voice") == f["voice"] for b in swarm["bots"]):
        return False
    return True


def find_swarms(f):
    col = collection()
    if col is not None:
        try:
            docs = list(col.find(mongo_query(f), {"_id": 0}).sort("created_at", 1))
            return docs, "mongo"
        except PyMongoError as e:
            mark_down(e)
    return [s for s in load_data()["swarms"] if matches(s, f)], "json"


# ---------- building swarms ----------

def make_swarm(text, daily_date=None):
    swarm_id = f"swarm_{uuid.uuid4().hex[:8]}"
    rng = random.Random(text)
    lat, lon = random_location(rng)

    bots = generate_all_waves(text)
    for i, b in enumerate(bots):
        b["id"] = f"{swarm_id}_b{i}"

    return {
        "id": swarm_id,
        "created_at": datetime.now().isoformat(timespec="seconds"),
        "daily_date": daily_date,
        # Bot-style handle on purpose: nothing marks the original as human.
        "original": {"text": text, "handle": make_handle(rng), "lat": lat, "lon": lon},
        "bots": bots,
    }


def ensure_daily_swarm():
    today = date.today()
    if has_daily(today.isoformat()):
        return
    text = DAILY_CLAIMS[today.toordinal() % len(DAILY_CLAIMS)]
    insert_swarm(make_swarm(text, daily_date=today.isoformat()))


def restore_seed():
    """Replace everything (Mongo + JSON) with the seed swarms, re-stamped as recent."""
    try:
        with open(SEED_FILE, "r", encoding="utf-8") as f:
            seed = json.load(f).get("swarms", [])
    except (FileNotFoundError, json.JSONDecodeError):
        seed = []

    now = datetime.now()
    for i, s in enumerate(seed):
        s["created_at"] = (now - timedelta(hours=0.4 * i)).isoformat(timespec="seconds")

    save_data({"swarms": seed})
    col = collection()
    if col is not None:
        try:
            col.delete_many({})
            if seed:
                col.insert_many([dict(s) for s in seed])
        except PyMongoError as e:
            mark_down(e)


# ---------- the "living" part ----------
# Swarms are stored in full. What is visible *now* is worked out from their age.

def live_view(swarm, now, warp_hours=0.0, voice=""):
    created = datetime.fromisoformat(swarm.get("created_at", now.isoformat()))
    age_h = (now - created).total_seconds() / 3600 + warp_hours

    visible = []
    for i, b in enumerate(swarm["bots"]):
        after = b.get("after_hours", 0)
        if after > age_h:
            continue                                 # this wave hasn't arrived yet
        if voice and b.get("voice") != voice:
            continue                                 # filtered out by the client

        out = dict(b)
        out["id"] = b.get("id", f"{swarm['id']}_b{i}")
        out["wave"] = b.get("wave", 0)
        out["available_at"] = (created + timedelta(hours=after)).isoformat(timespec="seconds")

        ban = b.get("ban_after_hours")
        out["banned"] = ban is not None and age_h >= ban
        if ban is not None:
            out["banned_at"] = (created + timedelta(hours=ban)).isoformat(timespec="seconds")
        visible.append(out)

    result = {k: v for k, v in swarm.items() if k != "bots"}
    result["created_at"] = created.isoformat(timespec="seconds")
    result["age_hours"] = round(age_h, 2)
    result["bots"] = visible
    return result


# ---------- routes ----------

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/amplify", methods=["POST"])
def amplify():
    payload = request.get_json(silent=True) or {}
    text = str(payload.get("text", "")).strip()

    if not text or len(text) > 200:
        return jsonify({"error": "Text must be 1-200 characters."}), 400

    with lock:
        swarm = make_swarm(text)
        insert_swarm(swarm)
        return jsonify(live_view(swarm, datetime.now()))


@app.route("/api/swarms", methods=["GET"])
def swarms():
    warp = request.args.get("warp_hours", default=0.0, type=float)
    warp = max(0.0, min(warp, 24 * 30))
    filters = read_filters()

    with lock:
        ensure_daily_swarm()
        docs, source = find_swarms(filters)

    now = datetime.now()
    return jsonify({
        "now": now.isoformat(timespec="seconds"),
        "source": source,   # "mongo" or "json": handy for checking the connection
        "swarms": [live_view(s, now, warp, filters["voice"]) for s in docs],
    })


@app.route("/api/reset", methods=["POST"])
def reset():
    # Wipes the collection. Remove this route (or protect it) before sharing a live copy.
    with lock:
        restore_seed()
    return jsonify({"ok": True})


if __name__ == "__main__":
    os.makedirs("data", exist_ok=True)
    if not os.path.exists(DATA_FILE):
        restore_seed()
    app.run(debug=True)
