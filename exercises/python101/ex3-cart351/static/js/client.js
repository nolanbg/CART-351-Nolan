/* PLEASE DO NOT CHANGE THIS FRAMEWORK ....
the get requests are all implemented and working ... 
so there is no need to alter ANY of the existing code: 
rather you just ADD your own ... */

window.onload = function () {
  document.querySelector("#queryChoice").selectedIndex = 0;
  //create once :)

  /*************************************************************
   * EXERCISE 4 HELPERS (used by queries three -> six)
   *************************************************************/
  let animId = null; // id of the running requestAnimationFrame loop

  // one colour per mood, reused by several visualizations
  const moodColors = {
    happy: "#ffd23f", sad: "#4d79ff", angry: "#ff3b3b", neutral: "#b8b8b8",
    calm: "#6ec6ff", anxious: "#c77dff", serene: "#9be7c4", moody: "#a0527c",
    well: "#ff9f6e", hurt: "#ff6fa5",
  };

  // stop any running animation + remove click handler from a previous view
  function stopAnimation() {
    if (animId !== null) {
      cancelAnimationFrame(animId);
      animId = null;
    }
    document.querySelector("#childOne").onclick = null;
  }

  /* animation loop that stops by itself when the view is replaced.
     "sentinel" is an element we put inside #childOne: when the template
     clears #childOne (user picks another query), it's no longer connected
     to the page and the loop ends. step() may return false to stop early. */
  function runLoop(sentinel, step) {
    function frame(t) {
      if (!sentinel.isConnected) { animId = null; return; }
      if (step(t) === false) { animId = null; return; }
      animId = requestAnimationFrame(frame);
    }
    animId = requestAnimationFrame(frame);
  }

  // the results array from the server (guard against non-entry items)
  function getRows(resultObj) {
    return resultObj.results.filter((r) => r && r.dataId !== undefined);
  }

  // create a myDataPoint (a div) and make sure it is absolutely positioned
  function makePoint(row, color, cssStyle) {
    const p = new myDataPoint(
      row.dataId, row.day, row.weather, row.start_mood, row.after_mood,
      row.after_mood_strength, row.event_affect_strength, row.event_name,
      color, document.querySelector("#childOne"), cssStyle
    );
    p.container.style.position = "absolute";
    return p;
  }

  // small tooltip that lives inside #childOne
  function makeTooltip() {
    const parent = document.querySelector("#childOne");
    const tip = document.createElement("div");
    tip.style.cssText =
      "position:absolute;display:none;pointer-events:none;z-index:50;" +
      "background:rgba(0,0,0,.85);color:#fff;padding:6px 10px;" +
      "border-radius:6px;font:12px sans-serif;white-space:nowrap;";
    parent.appendChild(tip);
    return {
      el: tip,
      show(evt, html) {
        tip.innerHTML = html;
        tip.style.display = "block";
        const r = (tip.offsetParent || parent).getBoundingClientRect();
        tip.style.left = evt.clientX - r.left + 14 + "px";
        tip.style.top = evt.clientY - r.top + 14 + "px";
      },
      hide() { tip.style.display = "none"; },
    };
  }

  function describePoint(p) {
    return (
      `<b>${p.event_name}</b><br>${p.day}, ${p.weather}<br>` +
      `${p.start_mood} → ${p.after_mood}<br>` +
      `mood strength ${p.am_strength}, event strength ${p.event_affect_strength}`
    );
  }

  // small helper to add a styled absolutely positioned div
  function addDiv(css, html) {
    const d = document.createElement("div");
    d.style.cssText = "position:absolute;" + css;
    if (html) d.innerHTML = html;
    document.querySelector("#childOne").appendChild(d);
    return d;
  }

  /*****************************************************************
   * QUERY THREE: positive after_mood -> ORBITING "MOOD SOLARSYSTEMS"
   * one "sun" per positive mood; each entry orbits its sun.
   * stronger mood = closer to the sun, faster and bigger.
   * hover = tooltip. animated with requestAnimationFrame.
   *****************************************************************/
  function displayAsOrbits(resultObj) {
    stopAnimation();
    dataPoints = [];
    const rows = getRows(resultObj);
    const moodList = resultObj.moods; // the 5 positive moods
    const parent = document.querySelector("#childOne");

    const W = window.innerWidth;
    const H = 520;
    const cy = 250;
    const colW = W / moodList.length;
    const maxR = Math.min(120, colW / 2 - 10);
    parent.style.height = H + "px";

    document.querySelector("#parent-wrapper").style.background = "rgb(10, 14, 40)";
    description.textContent = "POSITIVE AFTER-MOODS: ORBIT DISTANCE = STRENGTH (HOVER A DOT)";
    description.style.color = "rgb(255, 210, 63)";

    const tip = makeTooltip();

    // the suns + labels
    moodList.forEach((m, i) => {
      const cx = colW * (i + 0.5);
      addDiv(
        `left:${cx - 13}px;top:${cy - 13}px;width:26px;height:26px;border-radius:50%;` +
          `background:${moodColors[m]};box-shadow:0 0 25px ${moodColors[m]};`
      );
      addDiv(
        `left:${cx - 60}px;top:${H - 50}px;width:120px;text-align:center;` +
          `color:${moodColors[m]};font:bold 16px sans-serif;`,
        m
      );
    });

    // the orbiting dots
    const orbiters = rows.map((d) => {
      const idx = moodList.indexOf(d.after_mood);
      const p = makePoint(d, moodColors[d.after_mood], "point_two");
      const size = 4 + p.am_strength * 0.8;
      const s = p.container.style;
      s.width = size + "px";
      s.height = size + "px";
      s.borderRadius = "50%";
      s.opacity = 0.85;

      p.container.addEventListener("mouseenter", (e) => {
        tip.show(e, describePoint(p));
        s.outline = "2px solid #fff";
      });
      p.container.addEventListener("mousemove", (e) => tip.show(e, describePoint(p)));
      p.container.addEventListener("mouseleave", () => {
        tip.hide();
        s.outline = "none";
      });
      dataPoints.push(p);

      return {
        p,
        half: size / 2,
        cx: colW * (idx + 0.5),
        // strength 9 -> closest (25px), strength 1 -> farthest (maxR)
        r: maxR - ((p.am_strength - 1) / 8) * (maxR - 25),
        a0: Math.random() * Math.PI * 2,
        w: (0.2 + p.am_strength * 0.12) * 0.1, 
      };
    });

    runLoop(tip.el, (t) => {
      orbiters.forEach((o) => {
        const a = o.a0 + (o.w * t) / 1000;
        o.p.update(
          o.cx + Math.cos(a) * o.r - o.half,
          cy + Math.sin(a) * o.r * 0.8 - o.half // 0.8 = slightly squashed ellipse
        );
      });
    });
  }

  /*****************************************************************
   * QUERY FOUR: all entries sorted by event -> RADIAL "SUNBURST"
   * one wedge per event (in the order MongoDB sorted them), distance
   * from the centre = event_affect_strength, colour = after_mood.
   * dots fly out on load; hover highlights every dot of that event.
   *****************************************************************/
  function displayAsRadial(resultObj) {
    stopAnimation();
    dataPoints = [];
    const rows = getRows(resultObj);
    const parent = document.querySelector("#childOne");

    // events in the order they arrive (already sorted by MongoDB) + counts
    const events = [];
    const counts = {};
    rows.forEach((r) => {
      if (!events.includes(r.event_name)) events.push(r.event_name);
      counts[r.event_name] = (counts[r.event_name] || 0) + 1;
    });

    const W = window.innerWidth;
    const H = 820;
    const cx = W / 2;
    const cy = H / 2;
    const innerR = 70;
    const outerR = Math.min(350, W / 2 - 20);
    const sector = (2 * Math.PI) / events.length;
    parent.style.height = H + "px";

    document.querySelector("#parent-wrapper").style.background = "rgb(24, 8, 36)";
    description.textContent = "EVENTS AS WEDGES: DISTANCE = EVENT STRENGTH, COLOUR = AFTER MOOD";
    description.style.color = "rgb(199, 125, 255)";

    const tip = makeTooltip();

    // guide rings (strength 1,3,5,7,9)
    [1, 3, 5, 7, 9].forEach((level) => {
      const r = innerR + (level / 9) * (outerR - innerR);
      addDiv(
        `left:${cx - r}px;top:${cy - r}px;width:${2 * r}px;height:${2 * r}px;` +
          "border-radius:50%;border:1px dashed rgba(255,255,255,.15);pointer-events:none;"
      );
    });

    // wedge dividers
    events.forEach((ev, i) => {
      const a = i * sector;
      addDiv(
        `left:${cx + Math.cos(a) * innerR}px;top:${cy + Math.sin(a) * innerR}px;` +
          `width:${outerR - innerR}px;height:1px;background:rgba(255,255,255,.25);` +
          `transform-origin:0 50%;transform:rotate(${a}rad);pointer-events:none;`
      );
    });

    // label in the middle
    const defaultText = "hover a dot<br><small>(or a wedge)</small>";
    const centre = addDiv(
      `left:${cx - 65}px;top:${cy - 65}px;width:130px;height:130px;display:flex;` +
        "align-items:center;justify-content:center;text-align:center;color:#fff;" +
        "font:13px sans-serif;pointer-events:none;",
      defaultText
    );

    const dots = rows.map((r, i) => {
      const p = makePoint(r, moodColors[r.after_mood], "point_two");
      const s = p.container.style;
      s.width = "8px";
      s.height = "8px";
      s.borderRadius = "50%";
      s.opacity = 0.85;
      dataPoints.push(p);

      p.container.addEventListener("mouseenter", (e) => {
        dataPoints.forEach((q) => {
          q.container.style.opacity = q.event_name === p.event_name ? 1 : 0.1;
        });
        centre.innerHTML = `<b>${p.event_name}</b><br>${counts[p.event_name]} entries`;
        tip.show(e, describePoint(p));
      });
      p.container.addEventListener("mousemove", (e) => tip.show(e, describePoint(p)));
      p.container.addEventListener("mouseleave", () => {
        dataPoints.forEach((q) => (q.container.style.opacity = 0.85));
        centre.innerHTML = defaultText;
        tip.hide();
      });

      p.update(cx - 4, cy - 4);
      return {
        p,
        angle: events.indexOf(r.event_name) * sector + sector * (0.1 + Math.random() * 0.8),
        targetR:
          innerR + (p.event_affect_strength / 9) * (outerR - innerR) + (Math.random() - 0.5) * 10,
        delay: (i / rows.length) * 1200,
      };
    });

    // intro animation: every dot flies from the centre to its place
    let t0 = null;
    runLoop(tip.el, (t) => {
      if (t0 === null) t0 = t;
      const elapsed = t - t0;
      dots.forEach((o) => {
        const prog = Math.min(Math.max((elapsed - o.delay) / 900, 0), 1);
        const eased = 1 - Math.pow(1 - prog, 3);
        const r = o.targetR * eased;
        o.p.update(cx + Math.cos(o.angle) * r - 4, cy + Math.sin(o.angle) * r - 4);
      });
      if (elapsed > 1200 + 900) return false; // done: stop the loop
    });
  }

  /*****************************************************************
   * QUERY FIVE: Monday/Tuesday sorted by event strength
   * -> TWO LANES OF GROWING BARS
   * bar height = event_affect_strength, colour = after_mood.
   * bars grow in (CSS transition, staggered), hover = tooltip,
   * click a bar = pin its details in the info panel.
   *****************************************************************/
  function displayAsLanes(resultObj) {
    stopAnimation();
    dataPoints = [];
    const rows = getRows(resultObj);
    const parent = document.querySelector("#childOne");
    const days = resultObj.days; // ["Monday","Tuesday"]

    // split into lanes, keeping the order MongoDB gave us
    const lanes = {};
    days.forEach((d) => (lanes[d] = []));
    rows.forEach((r) => {
      if (lanes[r.day]) lanes[r.day].push(r);
    });

    const W = window.innerWidth;
    const laneH = 220;
    const leftPad = 100;
    const rightPad = 40;
    const H = 50 + 2 * laneH + 50 + 30;
    const maxCount = Math.max(...days.map((d) => lanes[d].length));
    const slot = (W - leftPad - rightPad) / maxCount;
    const barW = Math.max(2, slot - 1);
    parent.style.height = H + "px";

    document.querySelector("#parent-wrapper").style.background = "rgb(22, 40, 34)";
    description.textContent = "MONDAY vs TUESDAY: SORTED BY EVENT STRENGTH (CLICK A BAR)";
    description.style.color = "rgb(155, 231, 196)";

    const tip = makeTooltip();
    const info = addDiv(
      `left:${leftPad}px;top:8px;color:#fff;font:13px sans-serif;`,
      "Click a bar for details"
    );

    let selected = null;
    const bars = [];

    days.forEach((day, i) => {
      const laneTop = 50 + i * (laneH + 50);
      const baseline = laneTop + laneH;

      addDiv(`left:10px;top:${baseline - 30}px;color:#fff;font:bold 15px sans-serif;`, day);
      addDiv(
        `left:${leftPad - 10}px;top:${baseline}px;width:${W - leftPad - rightPad + 10}px;` +
          "height:2px;background:rgba(255,255,255,.5);"
      );

      lanes[day].forEach((row, j) => {
        const p = makePoint(row, moodColors[row.after_mood], "point_two");
        const h = (p.event_affect_strength * (laneH - 20)) / 9;
        const s = p.container.style;
        s.width = barW + "px";
        s.height = "0px";
        s.borderRadius = "2px 2px 0 0";
        s.opacity = 0.85;
        const delay = j * 7;
        s.transition =
          `height .8s ease-out ${delay}ms, top .8s ease-out ${delay}ms, opacity .2s`;
        p.update(slot * j + leftPad, baseline); // start flat on the baseline

        p.container.addEventListener("mouseenter", (e) => {
          s.opacity = 1;
          tip.show(e, describePoint(p));
        });
        p.container.addEventListener("mousemove", (e) => tip.show(e, describePoint(p)));
        p.container.addEventListener("mouseleave", () => {
          s.opacity = 0.85;
          tip.hide();
        });
        p.container.addEventListener("click", () => {
          if (selected) selected.style.outline = "none";
          selected = p.container;
          s.outline = "2px solid #fff";
          info.innerHTML = describePoint(p).replace(/<br>/g, " &nbsp;|&nbsp; ");
        });

        dataPoints.push(p);
        bars.push({ p, h, baseline });
      });
    });

    // force the browser to render the flat bars, then grow them
    void parent.offsetHeight;
    bars.forEach((b) => {
      b.p.container.style.height = b.h + "px";
      b.p.update(b.p.x, b.baseline - b.h);
    });
  }

  /*****************************************************************
   * QUERY SIX: negative -> negative, sorted by weather
   * -> A COLUMN OF "WEATHER" PER WEATHER TYPE
   * each entry falls inside its weather's column, with a look that
   * matches the weather. mood strength = fall speed.
   * click = scatter the nearby particles (they drift back).
   * the storm column flashes the sky every now and then.
   *****************************************************************/
  function displayAsWeather(resultObj) {
    stopAnimation();
    dataPoints = [];
    const rows = getRows(resultObj);
    const parent = document.querySelector("#childOne");
    const wrapper = document.querySelector("#parent-wrapper");

    // how each weather looks: size, speed multiplier, sideways sway
    const looks = {
      stormy: { color: "#9aa0ff", w: 2, h: 26, speed: 6, sway: 0, round: false, alpha: 0.9 },
      raining: { color: "#5fb4ff", w: 2, h: 18, speed: 4, sway: 0, round: false, alpha: 0.8 },
      snowing: { color: "#ffffff", w: 7, h: 7, speed: 1, sway: 20, round: true, alpha: 0.9 },
      cloudy: { color: "#c9d1d9", w: 28, h: 12, speed: 0.5, sway: 12, round: true, alpha: 0.45 },
      grey: { color: "#8a8f98", w: 30, h: 14, speed: 0.4, sway: 12, round: true, alpha: 0.5 },
      sunny: { color: "#ffd23f", w: 10, h: 10, speed: 0.8, sway: 6, round: true, alpha: 0.9 },
      clear: { color: "#7de3ff", w: 6, h: 6, speed: 1.2, sway: 4, round: true, alpha: 0.9 },
      fog: { color: "#dddddd", w: 40, h: 16, speed: 0.2, sway: 15, round: true, alpha: 0.3 },
    };

    // weather types present in the result, in the order MongoDB sorted them
    const present = [];
    const counts = {};
    rows.forEach((r) => {
      if (!present.includes(r.weather)) present.push(r.weather);
      counts[r.weather] = (counts[r.weather] || 0) + 1;
    });

    const W = window.innerWidth;
    const H = 620;
    const colW = W / present.length;
    const baseBg = "rgb(14, 20, 32)";
    parent.style.height = H + "px";
    wrapper.style.background = baseBg;
    description.textContent = "NEGATIVE → NEGATIVE MOODS BY WEATHER (CLICK TO SCATTER)";
    description.style.color = "rgb(125, 227, 255)";

    // column labels + separators (the first label also acts as the loop sentinel)
    let sentinel = null;
    present.forEach((w, i) => {
      const label = addDiv(
        `left:${colW * i}px;top:${H - 40}px;width:${colW}px;text-align:center;` +
          `color:${looks[w].color};font:bold 15px sans-serif;pointer-events:none;`,
        `${w} <small>(${counts[w]})</small>`
      );
      if (i === 0) sentinel = label;
      if (i > 0) {
        addDiv(
          `left:${colW * i}px;top:0;width:1px;height:${H}px;` +
            "background:rgba(255,255,255,.08);pointer-events:none;"
        );
      }
    });

    const parts = rows.map((r) => {
      const look = looks[r.weather];
      const p = makePoint(r, look.color, "point_two");
      const s = p.container.style;
      s.width = look.w + "px";
      s.height = look.h + "px";
      s.borderRadius = look.round ? "50%" : "2px";
      s.opacity = look.alpha;
      s.pointerEvents = "none";
      dataPoints.push(p);
      const col = present.indexOf(r.weather);
      return {
        p, look,
        hx: colW * (col + 0.5) + (Math.random() - 0.5) * colW * 0.8, // home x
        by: Math.random() * H, // falling y
        ox: 0, oy: 0, ivx: 0, ivy: 0, // displacement + impulse (from clicks)
        phase: Math.random() * Math.PI * 2,
        fall: look.speed * 100 * (0.5 + 0.1 * p.am_strength), // px per second
      };
    });

    // click = push nearby particles away from the click point
    parent.onclick = (e) => {
      if (!sentinel.isConnected) return;
      const rect = parent.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      parts.forEach((o) => {
        const dx = o.p.x - mx;
        const dy = o.p.y - my;
        const dist = Math.hypot(dx, dy) || 1;
        if (dist < 180) {
          const f = (1 - dist / 180) * 900;
          o.ivx += (dx / dist) * f;
          o.ivy += (dy / dist) * f;
        }
      });
    };

    function flash() {
      wrapper.style.background = "rgb(70, 75, 110)";
      setTimeout(() => {
        if (sentinel.isConnected) wrapper.style.background = baseBg;
      }, 90);
    }

    let last = null;
    runLoop(sentinel, (t) => {
      const dt = last === null ? 0.016 : Math.min((t - last) / 1000, 0.05);
      last = t;
      const decay = Math.pow(0.9, dt * 60);
      const back = Math.max(0, 1 - 1.5 * dt);

      parts.forEach((o) => {
        o.by += o.fall * dt;
        if (o.by > H - 50) o.by = -30; // wrap to top
        o.ox += o.ivx * dt;
        o.oy += o.ivy * dt;
        o.ivx *= decay;
        o.ivy *= decay;
        o.ox *= back;
        o.oy *= back;
        const sway = o.look.sway ? Math.sin((t / 1000) * 1.5 + o.phase) * o.look.sway : 0;
        o.p.update(o.hx + o.ox + sway - o.look.w / 2, o.by + o.oy);
      });

      if (present.includes("stormy") && Math.random() < dt * 0.25) flash();
    });
  }

  let description = document.querySelector("#Ex4_title");
  //array to hold the dataPoints
  let dataPoints = [];

  // /**** GeT THE DATA initially :: default view *******/
  // /*** no need to change this one  **/
  runQueryDefault("onload");

  /***** Get the data from drop down selection ****/
  let querySelectDropDown = document.querySelector("#queryChoice");

  querySelectDropDown.onchange = function () {
    console.log(this.value);
    let copyVal = this.value;
    console.log(copyVal);
    runQuery(copyVal);
  };

  /******************* RUN QUERY***************************  */
  async function runQuery(queryPath) {
    // // //build the url -end point
    const url = `/${queryPath}`;
    try {
      let res = await fetch(url);
      let resJSON = await res.json();
      console.log(resJSON);

      //reset the
      document.querySelector("#childOne").innerHTML = "";
      description.textContent = "";
      document.querySelector("#parent-wrapper").style.background =
        "rgba(51,102,255,.2)";

      switch (queryPath) {
        case "default": {
          displayAsDefault(resJSON);
          break;
        }
        
                case "three": {
          console.log("three");
          displayAsOrbits(resJSON);
          break;
        }
        case "four": {
          console.log("four");
          displayAsRadial(resJSON);
          break;
        }
        case "five": {
          console.log("five");
          displayAsLanes(resJSON);
          break;
        }
        case "six": {
          console.log("six");
          displayAsWeather(resJSON);
          break;
        }

        default: {
          console.log("default case");
          break;
        }
      } //switch
    } catch (err) {
      console.log(err);
    }
  }
  //will make a get request for the data ...

  /******************* RUN DEFAULT QUERY***************************  */
  async function runQueryDefault(queryPath) {
    // // //build the url -end point
    const url = `/${queryPath}`;
    try {
      let res = await fetch(url);
      let resJSON = await res.json();
      console.log(resJSON);
      displayAsDefault(resJSON);
    } catch (err) {
      console.log(err);
    }
  }
  /*******************DISPLAY AS GROUP****************************/

  function displayByGroups(resultObj, propOne, propTwo) {
    dataPoints = [];
    let finalHeight = 0;
    //order by WEATHER and Have the event names as the color  ....

    //set background of parent ... for fun ..
    document.querySelector("#parent-wrapper").style.background =
      "rgba(51, 153, 102,1)";
    description.textContent = "BY WEATHER AND ALSO HAVE EVENT NAMES {COLOR}";
    description.style.color = "rgb(179, 230, 204)";

    let coloredEvents = {};
    let resultSet = resultObj.results;

    //reget
    let possibleEvents = resultObj.events;
    let possibleColors = [
      "rgb(198, 236, 217)",
      "rgb(179, 230, 204)",
      "rgb(159, 223, 190)",
      "rgb(140, 217, 177)",
      "rgb(121, 210, 164)",
      "rgb(102, 204, 151)",
      "rgb(83, 198, 138)",
      "rgb(64, 191, 125)",
      "rgb(255, 204, 179)",
      "rgb(255, 170, 128)",
      "rgb(255, 153, 102)",
      "rgb(255, 136, 77)",
      "rgb(255, 119, 51)",
      "rgb(255, 102, 26)",
      "rgb(255, 85, 0)",
      "rgb(230, 77, 0)",
      "rgb(204, 68, 0)",
    ];

    for (let i = 0; i < possibleColors.length; i++) {
      coloredEvents[possibleEvents[i]] = possibleColors[i];
    }

    let offsetX = 20;
    let offsetY = 150;
    // find the weather of the first one ...
    let currentGroup = resultSet[0][propOne];
    console.log(currentGroup);
    let xPos = offsetX;
    let yPos = offsetY;

    for (let i = 0; i < resultSet.length - 1; i++) {
      dataPoints.push(
        new myDataPoint(
          resultSet[i].dataId,
          resultSet[i].day,
          resultSet[i].weather,
          resultSet[i].start_mood,
          resultSet[i].after_mood,
          resultSet[i].after_mood_strength,
          resultSet[i].event_affect_strength,
          resultSet[i].event_name,
          //map to the EVENT ...
          coloredEvents[resultSet[i].event_name],
          //last parameter is where should this go...
          document.querySelector("#childOne"),
          //which css style///
          "point_two"
        )
      );

      /** check if we have changed group ***/
      if (resultSet[i][propOne] !== currentGroup) {
        //update
        currentGroup = resultSet[i][propOne];
        offsetX += 150;
        offsetY = 150;
        xPos = offsetX;
        yPos = offsetY;
      }
      // if not just keep on....
      else {
        if (i % 10 === 0 && i !== 0) {
          xPos = offsetX;
          yPos = yPos + 15;
        } else {
          xPos = xPos + 15;
        }
      } //end outer else

      dataPoints[i].update(xPos, yPos);
      finalHeight = yPos;
    } //for

    document.querySelector("#childOne").style.height = `${finalHeight + 20}px`;
  } //function

  /*****************DISPLAY IN CIRCUlAR PATTERN:: <ONE>******************************/
  function displayInCirclularPattern(resultOBj) {
    //reset
    dataPoints = [];
    let xPos = 0;
    let yPos = 0;
    //for circle drawing
    let angle = 0;
    let centerX = window.innerWidth / 2;
    let centerY = 350;

    let scalar = 300;
    let yHeight = Math.cos(angle) * scalar + centerY;

    let resultSet = resultOBj.results;
    let coloredMoods = {};

    let possibleMoods = resultOBj.moods;
    let possibleColors = [
      "rgba(0, 64, 255,.5)",
      "rgba(26, 83, 255,.5)",
      "rgba(51, 102, 255,.7)",
      "rgba(51, 102, 255,.4)",
      "rgba(77, 121,255,.6)",
      "rgba(102, 140, 255,.6)",
      "rgba(128, 159, 255,.4)",
      "rgba(153, 179, 255,.3)",
      "rgba(179, 198, 255,.6)",
      "rgba(204, 217, 255,.4)",
    ];

    for (let i = 0; i < possibleMoods.length; i++) {
      coloredMoods[possibleMoods[i]] = possibleColors[i];
    }

    //set background of parent ... for fun ..
    document.querySelector("#parent-wrapper").style.background =
      "rgba(0, 26, 102,1)";
    description.textContent = "BY AFTER MOOD";
    description.style.color = "rgba(0, 64, 255,.5)";

    for (let i = 0; i < resultSet.length - 1; i++) {
      dataPoints.push(
        new myDataPoint(
          resultSet[i].dataId,
          resultSet[i].day,
          resultSet[i].weather,
          resultSet[i].start_mood,
          resultSet[i].after_mood,
          resultSet[i].after_mood_strength,
          resultSet[i].event_affect_strength,
          resultSet[i].event_name,
          //map to the day ...
          coloredMoods[resultSet[i].after_mood],
          //last parameter is where should this go...
          document.querySelector("#childOne"),
          //which css style///
          "point_two"
        )
      );
      /*** circle drawing ***/
      xPos = Math.sin(angle) * scalar + centerX;
      yPos = Math.cos(angle) * scalar + centerY;
      angle += 0.13;

      if (angle > 2 * Math.PI) {
        angle = 0;
        scalar -= 20;
      }
      dataPoints[i].update(xPos, yPos);
    } //for

    document.querySelector("#childOne").style.height = `${yHeight}px`;
  } //function

  /*****************DISPLAY AS DEFAULT GRID :: AT ONLOAD ******************************/
  function displayAsDefault(resultOBj) {
    //reset
    dataPoints = [];
    let xPos = 0;
    let yPos = 0;
    const NUM_COLS = 50;
    const CELL_SIZE = 20;
    let coloredDays = {};
    let resultSet = resultOBj.results;
    possibleDays = resultOBj.days;
    /*
  1: get the array of days (the second entry in the resultOBj)
  2: for each possible day (7)  - create a key value pair -> day: color and put in the
  coloredDays object
  */
    console.log(possibleDays);
    let possibleColors = [
      "rgb(255, 102, 153)",
      "rgb(255, 77, 136)",
      "rgb(255, 51, 119)",
      "rgb(255, 26, 102)",
      "rgb(255, 0, 85)",
      "rgb(255, 0, 85)",
      "rgb(255, 0, 85)",
    ];

    for (let i = 0; i < possibleDays.length; i++) {
      coloredDays[possibleDays[i]] = possibleColors[i];
    }
/* for through each result
1: create a new MyDataPoint object and pass the properties from the db result entry to the object constructor
2: set the color using the coloredDays object associated with the resultSet[i].day
3:  put into the dataPoints array.
**/
    //set background of parent ... for fun ..
    document.querySelector("#parent-wrapper").style.background =
      "rgba(255,0,0,.4)";
    description.textContent = "DEfAULT CASE";
    description.style.color = "rgb(255, 0, 85)";

    //last  element is the helper array...
    for (let i = 0; i < resultSet.length - 1; i++) {
      dataPoints.push(
        new myDataPoint(
          resultSet[i].dataId,
          resultSet[i].day,
          resultSet[i].weather,
          resultSet[i].start_mood,
          resultSet[i].after_mood,
          resultSet[i].after_mood_strength,
          resultSet[i].event_affect_strength,
          resultSet[i].evnet_name,
          //map to the day ...
          coloredDays[resultSet[i].day],
          //last parameter is where should this go...
          document.querySelector("#childOne"),
          //which css style///
          "point"
        )
      );

      /** this code is rather brittle - but does the job for now .. draw a grid of data points ..
//*** drawing a grid ****/
      if (i % NUM_COLS === 0) {
        //reset x and inc y (go to next row)
        xPos = 0;
        yPos += CELL_SIZE;
      } else {
        //just move along in the column
        xPos += CELL_SIZE;
      }
      //update the position of the data point...
      dataPoints[i].update(xPos, yPos);
    } //for
    document.querySelector("#childOne").style.height = `${yPos + CELL_SIZE}px`;
  } //function

  /***********************************************/
};
