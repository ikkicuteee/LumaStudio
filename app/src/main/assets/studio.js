"use strict";
const $ = (s) => document.querySelector(s),
  main = $("main"),
  modal = $("dialog"),
  notice = $("output");
let project = null,
  selected = 0,
  section = "",
  undo = [],
  redo = [],
  pending = "",
  clock = 0,
  zoom = 70,
  recording = false;
let prefs = {
  theme: "sage",
  format: "jpg",
  quality: 93,
  fps: 30,
  autosave: true,
  hardware: false,
  maskRate: 12,
  ...JSON.parse(localStorage.prefs || "{}"),
};
let timer,
  toastTimer,
  busy = false;
const video = () => project?.kind === "Video";
const current = () =>
  video()
    ? [...project.clips, ...project.tracks][selected]
    : project.layers[selected];
const clone = (x) => JSON.parse(JSON.stringify(x));
const clamp = (v, l, h) => Math.min(h, Math.max(l, v));
function el(tag, cls = "", text = "") {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
}
function btn(label, fn, cls = "") {
  const b = el("button", cls, label);
  b.type = "button";
  b.onclick = fn;
  return b;
}
function toolGlyph(label) {
  const key = label.toLowerCase();
  for (const [pattern, glyph] of [
    [/^zoom \+/, "PlusZoom"],
    [/zoom/, "Zoom"],
    [/split/, "Split"],
    [/trim/, "Trim"],
    [/rotate|reset/, "Rotate"],
    [/flip/, "Flip"],
    [
      /remove bg|green screen|select object|background|mask|transparent/,
      "Person",
    ],
    [/delete|clear/, "Delete"],
    [/duplicate/, "Copy"],
    [/keyframe/, "Key"],
    [/later|lower/, "Down"],
    [/earlier|raise/, "Up"],
    [/voice|record/, "Voice"],
    [/noise|audio|wave/, "Audio"],
    [/speed|ramp/, "Speed"],
    [/live clip/, "Play"],
    [/video|movie|clips/, "Movie"],
    [/brush size|settings|custom|numeric|curve|selection/, "Expert"],
    [/crop/, "Basic"],
    [/undo/, "Undo"],
    [/erase|remove object/, "Erase"],
    [/brush|ink/, "Draw"],
    [/restore|auto|repair|mi-gan/, "Repair"],
    [/sticker/, "Sticker"],
    [/file|relink|import/, "Folder"],
    [/text|font|subtitle/, "Text"],
    [/save/, "Save"],
    [/close|cancel/, "Close"],
    [/apply|done/, "Done"],
    [/blend|mixer|transition|invert/, "Filters"],
    [/image|photo|backdrop|source|gallery|watermark/, "Photo"],
    [/grid/, "Menu"],
    [/canvas|freeform|fit/, "Canvas"],
  ])
    if (pattern.test(key)) return glyph;
  return "Layers";
}
function labelTool(button) {
  if (
    !button ||
    button.tagName !== "BUTTON" ||
    button.querySelector("svg") ||
    !button.textContent
  )
    return;
  const label = button.textContent.replace(/^＋\s*/, "");
  const decorated = icon(toolGlyph(label), label, null);
  button.classList.add("toolAction");
  button.replaceChildren(...decorated.childNodes);
}
function row(...buttons) {
  const r = el("div", "row wrap");
  buttons.forEach(labelTool);
  r.append(...buttons);
  return r;
}
function toast(msg) {
  notice.textContent = msg;
  notice.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (notice.hidden = true), 4100);
}
function progress(msg, cancel = false) {
  busy = !!msg;
  const a = $("aside");
  a.hidden = !msg;
  a.textContent = msg || "";
  if (cancel) a.append(btn("Cancel", () => Studio.cancel()));
}
function fields(title, values, commit) {
  const form = el("form");
  form.append(el("h2", "", title));
  const data = {};
  for (const [k, label, v, options] of values) {
    const l = el("label"),
      input = el(Array.isArray(options) ? "select" : "input");
    if (Array.isArray(options))
      for (const o of options) input.add(new Option(o, o));
    else if (typeof v === "boolean") {
      input.type = "checkbox";
      input.checked = v;
    } else if (typeof v === "number") {
      input.type = "number";
      input.min = options?.min ?? 0;
      input.max = options?.max ?? 16384;
      input.step = options?.step ?? 1;
    } else input.type = options || "text";
    input.name = k;
    input.required = typeof v !== "boolean";
    input.value = v;
    l.append(el("span", "", label), input);
    form.append(l);
    data[k] = () =>
      typeof v === "boolean"
        ? input.checked
        : typeof v === "number"
          ? Number(input.value)
          : input.value.trim();
  }
  const actions = el("nav"),
    ok = btn("Apply", () => {}, "solid");
  ok.type = "submit";
  actions.append(
    btn("Cancel", () => modal.close()),
    ok,
  );
  [...actions.children].forEach(labelTool);
  form.append(actions);
  form.onsubmit = (e) => {
    e.preventDefault();
    let result = {};
    for (const k in data) result[k] = data[k]();
    modal.close();
    commit(result);
  };
  modal.replaceChildren(form);
  modal.showModal();
}
function settings() {
  fields(
    "Studio settings",
    [
      ["theme", "Palette", prefs.theme, ["sage", "ocean", "lavender"]],
      ["gpu", "GPU live preview", prefs.gpu !== false],
      ["maskRate", "AI samples / second", prefs.maskRate, [6, 12, 24]],
      ["autosave", "Autosave", prefs.autosave],
    ],
    (v) => {
      Object.assign(prefs, v);
      localStorage.prefs = JSON.stringify(prefs);
      home();
    },
  );
  const f = $("form");
  f.insertBefore(
    el(
      "p",
      "",
      "Sage Calm, Ocean Mist or Lavender Dusk. Luma Studio processes your media locally. Only voice recording uses the microphone.",
    ),
    f.lastChild,
  );
  f.insertBefore(
    btn(
      "Clear temporary renders",
      () => {
        Studio.clear();
        toast("Render cache cleared");
      },
      "pill",
    ),
    f.lastChild,
  );
}
function pick(type, mode) {
  pending = mode;
  sessionStorage.pending = mode;
  if (type === "image" || type === "video") {
    const options = el("div");
    options.append(
      el("h2", "", "Import media"),
      row(
        btn("Gallery", () => {
          modal.close();
          Studio.gallery(type);
        }),
        btn("Files", () => {
          modal.close();
          Studio.pick(type);
        }),
      ),
    );
    modal.replaceChildren(options);
    modal.showModal();
  } else Studio.pick(type);
}
// Only dismiss when a tap starts and ends outside the dialog. A slider drag
// that ends beyond the panel must not throw away an edit.
function outsideDialog(e) {
  const r = modal.getBoundingClientRect();
  return (
    e.clientX < r.left ||
    e.clientX > r.right ||
    e.clientY < r.top ||
    e.clientY > r.bottom
  );
}
let backdropPointer = null;
modal.addEventListener("pointerdown", (e) => {
  backdropPointer = outsideDialog(e) ? e.pointerId : null;
});
modal.addEventListener("pointerup", (e) => {
  if (backdropPointer === e.pointerId && outsideDialog(e)) modal.close();
  backdropPointer = null;
});
document.addEventListener(
  "pointerdown",
  () => {
    notice.hidden = true;
  },
  true,
);
function home() {
  stopTimeline();
  previewKey = "";
  $("video")?.releaseLive?.();
  clearTimeout(timer);
  tiles.clear();
  project = null;
  localStorage.removeItem("open");
  Studio.landscape(false);
  document.body.className = prefs.theme;
  main.className = "home";
  const brand = el("div", "brand"),
    mark = el("div", "lumaMark");
  mark.setAttribute("aria-hidden", "true");
  mark.append(el("i"), el("i"), el("i"));
  const title = el("h1", "", "Luma");
  title.append(el("span", "", " Studio"));
  brand.append(mark, title);
  const choices = el("div", "choices");
  choices.append(
    icon("Photo", "Photo", () => library("Photo")),
    icon("Movie", "Video", () => library("Video")),
    icon("Folder", "Projects", () => library("Projects")),
  );
  main.replaceChildren(brand, choices);
}
let projectTab = null;
function library(kind) {
  const photo = kind === "Photo",
    projects = kind === "Projects",
    actions = row(),
    list = el("div", "recent");
  function option(symbol, label, fn) {
    actions.append(
      icon(symbol, label, () => {
        modal.close();
        fn();
      }),
    );
  }
  if (!projects) {
    option("Photo", "Gallery", () => {
      pending = sessionStorage.pending = kind;
      Studio.gallery(photo ? "image" : "video");
    });
    option("Folder", "Files", () => {
      pending = sessionStorage.pending = kind;
      Studio.pick(photo ? "image" : "video");
    });
    if (photo) {
      option("Canvas", "Blank", () => create("Photo", []));
      option("Menu", "Collage", () => pick("image", "Collage"));
    }
  }
  if (projects) option("Expert", "Settings", settings);
  const top = el("header");
  top.append(
    el("h2", "", projects ? "Projects" : "Edit " + kind),
    icon("Close", "Close", () => modal.close(), true),
  );
  const content = el("section", "library");
  content.append(top, actions);
  if (projects) {
    const records = JSON.parse(Studio.list());
    const group = (type) => (type === "Video" ? "Videos" : "Photos");
    const tabs = el("nav", "projectTabs");
    tabs.setAttribute("aria-label", "Project type");
    function selectTab(category) {
      projectTab = category;
      for (const tab of tabs.children)
        tab.setAttribute(
          "aria-pressed",
          String(tab.dataset.group === category),
        );
      list.replaceChildren();
      for (const [id, name, type, thumb] of records) {
        if (group(type) !== category) continue;
        const card = el("article", "row"),
          open = btn(
            "",
            () => {
              modal.close();
              openProject(JSON.parse(Studio.load(id)));
            },
            "row",
          );
        const img = el("img");
        if (thumb) img.src = thumb;
        open.append(img, el("strong", "", name));
        const manage = icon(
          "More",
          "Manage",
          () => {
            modal.close();
            fields(
              "Manage project",
              [
                ["name", "Name", name],
                ["remove", "Delete project", false],
              ],
              (v) => {
                if (v.remove) {
                  modal.replaceChildren(
                    el("h2", "", "Delete this project?"),
                    el("p", "", name),
                    row(
                      btn("Cancel", () => modal.close()),
                      btn("Delete", () => {
                        Studio.delete(id);
                        modal.close();
                        library(kind);
                      }),
                    ),
                  );
                  modal.showModal();
                  return;
                }
                const p = JSON.parse(Studio.load(id));
                p.name = v.name || name;
                const err = Studio.save(JSON.stringify(p), "");
                if (err) toast(err);
                library(kind);
              },
            );
          },
          true,
        );
        card.append(open, manage);
        list.append(card);
      }
      if (!list.children.length)
        list.append(
          el(
            "p",
            "",
            "No saved " +
              (category === "Videos" ? "videos" : "photos") +
              " yet.",
          ),
        );
      list.scrollTop = 0;
    }
    for (const [label, glyph] of [
      ["Photos", "Photo"],
      ["Videos", "Movie"],
    ]) {
      const count = records.filter((row) => group(row[2]) === label).length;
      const tab = icon(glyph, label, () => selectTab(label));
      tab.append(el("small", "", String(count)));
      tab.dataset.group = label;
      tabs.append(tab);
    }
    content.append(tabs, list, actions);
    selectTab(projectTab || group(records[0]?.[2]));
  }
  modal.replaceChildren(content);
  modal.showModal();
}
function layer(o) {
  if (o.type === "image") o = { ...o, w0: o.w, h0: o.h, w: 1, h: 1 };
  return {
    x: 0.5,
    y: 0.5,
    w: 1,
    h: 1,
    scale: 1,
    opacity: 1,
    rotation: 0,
    blend: "source-over",
    ...o,
  };
}
function create(kind, items) {
  const first = items[0],
    ratio = kind === "Collage" ? 1 : first?.w > 0 ? first.w / first.h : 1;
  const p = {
    id: crypto.randomUUID(),
    name: first?.name?.replace(/\.[^.]+$/, "") || "Untitled",
    kind,
    ratio,
    original: kind === "Photo" && first?.name,
    bg: kind === "Video" ? "#000000" : "#ffffff",
    layers: [],
    clips: [],
    tracks: [],
    gap: 0,
    radius: 0,
  };
  if (kind === "Video") p.clips = items;
  else p.layers = items.map(layer);
  if (kind === "Collage") grid(p);
  openProject(p);
  save();
}
function openProject(p) {
  project = p;
  selected = 0;
  section = video() ? "Menu" : "";
  clock = 0;
  undo = [];
  redo = [];
  localStorage.open = p.id;
  Studio.landscape(video());
  editor();
}
function save(show = false) {
  clearTimeout(timer);
  if (!project) return;
  let thumb = "";
  const c = $("canvas");
  if (c?.width && c.dataset.ready) {
    const small = document.createElement("canvas");
    small.width = 200;
    small.height = Math.max(1, Math.min(300, 200 / project.ratio));
    small.getContext("2d").drawImage(c, 0, 0, small.width, small.height);
    thumb = small.toDataURL("image/jpeg", 0.78);
  }
  const err = Studio.save(JSON.stringify(project), thumb);
  if (err || show) toast(err || "Project saved");
}
function autosave() {
  if (prefs.autosave) {
    clearTimeout(timer);
    timer = setTimeout(save, 350);
  }
}
function checkpoint() {
  undo.push(JSON.stringify(project));
  if (undo.length > 30) undo.shift();
  redo = [];
}
function change(fn) {
  checkpoint();
  fn();
  refresh();
  autosave();
}
function restore(from, to) {
  if (!from.length) return;
  to.push(JSON.stringify(project));
  project = JSON.parse(from.pop());
  selected = 0;
  refresh();
  autosave();
}
function back() {
  if (modal.open) return modal.close();
  if (busy) return;
  if (recording) return Studio.mic();
  if (project) {
    if (!prefs.autosave) {
      modal.replaceChildren(
        el("h2", "", "Save changes?"),
        row(
          btn("Discard", () => {
            modal.close();
            home();
          }),
          btn(
            "Save",
            () => {
              modal.close();
              save();
              home();
            },
            "solid",
          ),
        ),
      );
      modal.showModal();
      return;
    }
    save();
    home();
  } else Studio.exit();
}
const glyphs = {
  Pause: "M8 5v14M16 5v14",
  Next: "M9 5l7 7-7 7",
  Photo:
    "M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2M3 17l5-5 4 4 4-5 5 6M11 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  Movie:
    "M3 9h18v10q0 2-2 2H5q-2 0-2-2V9L2 6l18-4 1 4-18 4M7 5l3 3m3-4 3 3M10 12l5 3-5 3z",
  More: "M6 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0M13 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0M20 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0",
  Close: "M6 6l12 12M6 18L18 6",
  Folder: "M2 6V4h8l3 3h9v13H2zM2 10h20",
  Delete: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15m-9 4v7m4-7v7",
  Copy: "M8 8h13v13H8zM4 16H3V3h13v1",
  Split: "M3 5h6v14H3zM15 5h6v14h-6zM12 2v20",
  Trim: "M3 4v16m18-16v16M3 12h18m-14-4-4 4 4 4m10-8 4 4-4 4",
  Rotate: "M4 12a8 8 0 1 0 2-5L3 10m0-6v6h6",
  Zoom: "M16 10a6 6 0 1 1-12 0 6 6 0 1 1 12 0m-2 4 7 7M7 10h6",
  PlusZoom: "M16 10a6 6 0 1 1-12 0 6 6 0 1 1 12 0m-2 4 7 7M7 10h6m-3-3v6",
  Speed: "M4 18a10 10 0 1 1 16 0H4zM12 14l5-6M6 12h1m5-6v1",
  Up: "M5 12l7-7 7 7m-7-7v15",
  Down: "M5 12l7 7 7-7m-7 7V4",
  Flip: "M12 2v20M8 6v12H2zM16 6v12h6z",
  Key: "M12 3l9 9-9 9-9-9zM9 12h6m-3-3v6",
  Export: "M4 14v6h16v-6M12 15V3m-5 5 5-5 5 5",
  Erase: "M3 14L14 3l7 7-11 11H9zM7 10l7 7m-4 4h11",
  Sticker: "M3 4h18v10l-7 7H3zM14 21v-7h7M8 9h.1M14 9h.1M8 13q2 2 4 1",

  Basic: "M7 3v14h14M3 7h14v14M14 14l6-6",
  Light:
    "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0",
  Expert:
    "M3 6h3m4 0h11M3 12h11m4 0h3M3 18h5m4 0h9M6 4v4h4V4zM14 10v4h4v-4zM8 16v4h4v-4z",
  Filters:
    "M13 9a5 5 0 1 1-10 0 5 5 0 1 1 10 0M21 9a5 5 0 1 1-10 0 5 5 0 1 1 10 0M17 16a5 5 0 1 1-10 0 5 5 0 1 1 10 0",
  Layers: "M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
  Draw: "M4 16L17 3l4 4L8 20l-5 1zM14 6l4 4",
  Repair: "M3 18l12-12 3 3L6 21zM5 3v6M2 6h6M18 14v6m-3-3h6M20 2v2m-1-1h2",
  Person:
    "M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5M15 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0M6 18c1-6 11-6 12 0",
  Canvas: "M3 5h18v14H3zM6 9V8h3m6 8h3v-1",
  Text: "M4 7V4h16v3M12 4v16m-4 0h8",
  Clips: "M3 4h18v16H3zM7 4v16M17 4v16M3 9h4m10 0h4M3 15h4m10 0h4",
  Audio:
    "M9 17V6l11-3v12M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0M20 15a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  Voice: "M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v4",
  Play: "M7 4l13 8-13 8z",
  Back: "M15 5l-7 7 7 7",
  Undo: "M9 5l-6 6 6 6M3 11h11q6 0 6 7",
  Redo: "M15 5l6 6-6 6m6-6H10q-6 0-6 7",
  Save: "M4 3h13l3 3v15H4zM8 3v6h8V3M8 21v-7h8v7",
  Done: "M4 12l5 5L20 6",
  Menu: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
};
function icon(name, label, action, only = false) {
  const button = btn("", action, "icon");
  button.setAttribute("aria-label", label);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"),
    path = document.createElementNS(svg.namespaceURI, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  path.setAttribute("d", glyphs[name]);
  svg.append(path);
  button.append(svg);
  if (!only) button.append(el("span", "", label));
  return button;
}
function completed(title, detail) {
  modal.replaceChildren(
    el("h2", "", title),
    el("p", "", detail),
    row(btn("Done", () => modal.close(), "solid")),
  );
  modal.showModal();
}
let cutoutMode = "",
  videoConfirm = false;
function cutout(o, mode) {
  const apply = () => {
    project.transparent = mode !== "green";
    if (!project.transparent) project.bg = "#00ff00";
  };
  if (!o.mask) {
    cutoutMode = mode;
    progress("Finding the person…");
    Studio.segment(o.id);
    return;
  }
  change(apply);
  cutoutNotice(mode);
}
function cutoutNotice(mode) {
  completed(
    mode === "green" ? "Green screen created" : "Background removed",
    mode === "green"
      ? "Green is now the canvas background. Other layers stay visible."
      : "The selected layer is cut out. Export as PNG to keep transparency.",
  );
}
function openTool(name) {
  if (section !== name) $(".tools").scrollTop = 0;
  section = name;
  refresh();
}
function wheel(box) {
  const ring = el("div", "wheel");
  ring.append(
    icon("Clips", "Media", () =>
      pick("video", "insert:" + Math.min(selected + 1, project.clips.length)),
    ),
    icon("Layers", "Layers", () => openTool("Tracks")),
    icon("Audio", "Audio", () => pick("audio", "track")),
    icon("Voice", recording ? "Stop" : "Voice", () => {
      pending = "track";
      Studio.mic();
    }),
    icon("Play", "Play timeline", toggleTimeline, true),
  );
  box.append(ring);
}
function selectionLabel() {
  const base = selected < project.clips.length;
  return (
    (base
      ? "Clip " + (selected + 1) + " / " + project.clips.length
      : "Layer " + (selected - project.clips.length + 1)) +
    "  ·  " +
    (current()?.name || current()?.type || "")
  );
}

function editor() {
  main.className = "editor " + (video() ? "movie" : "still");
  main.replaceChildren();
  const head = el("header"),
    body = el("div", "body"),
    stage = el("div", "stage"),
    canvas = el("canvas"),
    rail = el("div", "rail");
  head.append(
    icon("Back", "Back", back, true),
    el("strong", "", project.name),
    icon("Undo", "Undo", () => restore(undo, redo), true),
    icon("Redo", "Redo", () => restore(redo, undo), true),
    icon("Save", "Save", () => save(true), true),
    icon("Export", "Export", exportMenu),
  );
  stage.append(canvas);
  body.append(stage, rail);
  main.append(head, body);
  if (video()) {
    const player = el("video");
    player.hidden = true;
    player.controls = true;
    stage.append(player);
    main.append(el("div", "timeline"));
  } else {
    gestures(canvas);
    if (project.kind === "Photo") {
      const hold = btn("Compare", () => {}, "compare");
      hold.setAttribute("aria-label", "Hold to view original");
      hold.oncontextmenu = (e) => e.preventDefault();
      hold.onpointerdown = async (e) => {
        const source = project.layers.find((o) => o.type === "image");
        if (!source) return toast("Add a photo first.");
        hold.setPointerCapture(e.pointerId);
        hold.textContent = "Original";
        try {
          const img = await image(
            { ...source, id: source.originalId || source.id },
            1024,
          );
          if (!hold.hasPointerCapture(e.pointerId)) return;
          const original = img.cloneNode();
          original.className = "beforeImage";
          stage.append(original);
        } catch (error) {
          toast(error.message);
        }
      };
      hold.onlostpointercapture = () => {
        hold.textContent = "Compare";
        stage.querySelector(".beforeImage")?.remove();
      };
      stage.append(hold);
    }
  }
  rail.append(el("nav", "tabs"), el("div", "tools"));
  refresh();
}
function refresh(redraw = true) {
  if (!project) return;
  if (!current()) selected = 0;
  const nav = $(".tabs"),
    scroll = nav.scrollLeft;
  nav.replaceChildren();
  const movie = video();
  const entries = movie
    ? [
        ["Menu", "Menu"],
        ["Clips", "Clips"],
        ["Tracks", "Layers", "Layers"],
        ["Effects", "Effects", "Filters"],
        ["Person", "Cutout"],
        ["Canvas", "Canvas"],
      ]
    : [
        ["Basic", "Crop"],
        ["Light", "Adjust"],
        ["Filters", "Filters"],
        ["Person", "Cutout"],
        ["Text", "Text"],
        ["Layers", "Layers"],
        ["Repair", "Repair"],
        ["Draw", "Draw"],
        ["Expert", "Advanced"],
        ["Canvas", "Canvas"],
      ];
  for (const [name, label, glyph] of entries) {
    const button = icon(glyph || name, label, () => {
      if (name === "Text") return addText();
      openTool(section === name ? (movie ? "Menu" : "") : name);
      $(".tabs .active")?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
    });
    if (name === section) button.classList.add("active");
    nav.append(button);
  }
  nav.scrollLeft = scroll;
  const tools = $(".tools");
  tools.replaceChildren();
  tools.hidden = !section;
  if (movie) {
    timeline();
    tools.classList.toggle("radial", section === "Menu");
    if (section === "Menu") wheel(tools);
    else videoTools(tools);
  } else if (section) {
    const heading = el(
      "div",
      "panelTitle",
      entries.find((a) => a[0] === section)?.[1] || section,
    );
    heading.append(icon("Done", "Done", () => openTool(""), true));
    tools.append(heading);
    photoTools(tools);
  }
  tools.querySelectorAll(".wrap button").forEach(labelTool);
  if (redraw) draw();
}
function slider(box, obj, key, label, min, max, initial = 0, step = 1) {
  const l = el("label"),
    s = el("input"),
    v = el("b");
  s.type = "range";
  s.min = min;
  s.max = max;
  s.step = step;
  s.value = obj[key] ?? initial;
  v.textContent = s.value;
  let started = false;
  s.oninput = () => {
    if (!started) {
      checkpoint();
      started = true;
    }
    obj[key] = +s.value;
    v.textContent = s.value;
    draw();
    autosave();
  };
  s.onchange = () => {
    started = false;
    if (video()) timeline();
  };
  l.append(el("span", "", label), s, v);
  box.append(l);
}
function canvasTools(box) {
  const options = row();
  for (const item of [
    "1:1",
    "4:5",
    "3:4",
    "2:3",
    "3:2",
    "4:3",
    "16:9",
    "9:16",
    "21:9",
  ]) {
    const [w, h] = item.split(":").map(Number);
    options.append(btn(item, () => change(() => (project.ratio = w / h))));
  }
  options.append(
    btn("Custom", () =>
      fields(
        "Canvas",
        [
          ["w", "Width", Math.round(1000 * project.ratio), { min: 1 }],
          ["h", "Height", 1000, { min: 1 }],
          ["bg", "Background", project.bg, "color"],
        ],
        (v) =>
          change(() => {
            project.ratio = clamp(v.w / v.h, 0.1, 10);
            project.bg = v.bg;
          }),
      ),
    ),
    btn(project.fill ? "Fit media" : "Fill canvas", () =>
      change(() => (project.fill = !project.fill)),
    ),
  );
  box.append(options);
  if (!video()) {
    box.append(
      row(
        btn("Grid", () => change(() => grid(project))),
        btn("Freeform", () => change(() => (project.free = true))),
        btn("Transparent", () =>
          change(() => (project.transparent = !project.transparent)),
        ),
      ),
    );
    slider(box, project, "gap", "Spacing", 0, 20);
    slider(box, project, "radius", "Corners", 0, 50);
  }
}
function receive(kind, data) {
  if (kind === "message") {
    progress("");
    toast(data);
    refresh();
    return;
  }
  if (kind === "captions") {
    const captions = parseCaptions(data);
    if (captions.length > 100) return toast("Import up to 100 cues per file.");
    change(() => {
      selected = project.clips.length + project.tracks.length;
      project.tracks.push(...captions);
    });
    return;
  }
  if (kind === "derived") {
    progress("");
    const item = JSON.parse(data);
    change(() => {
      const o = current();
      o.originalId ??= o.id;
      o.id = item.id;
      o.w0 = item.w;
      o.h0 = item.h;
      delete o.mask;
    });
    toast("New source saved. Undo to return to the earlier version.");
    return;
  }
  if (kind === "progress") return progress(data, true);
  if (kind === "recording") {
    recording = true;
    refresh();
    return;
  }
  recording = false;
  progress("");
  if (kind === "error") {
    videoConfirm = false;
    cutoutMode = "";
  }
  if (kind === "error" || kind === "saved") {
    toast(kind === "saved" ? "Saved to " + data : data);
    if (project) refresh();
    return;
  }
  if (kind === "wave") {
    const { id, peaks } = JSON.parse(data);
    if (video()) {
      for (const c of [...project.clips, ...project.tracks])
        if (c.id === id) c.peaks = peaks;
      timeline();
      autosave();
    }
    return;
  }
  if (kind === "preview") {
    if (!video()) return;
    previewKey = previewRequest;
    previewRequest = "";
    if (videoConfirm) {
      videoConfirm = false;
      completed(
        "Green screen created",
        "Preview is ready. Export to save the rendered video.",
      );
      modal.addEventListener(
        "close",
        () => {
          if (video()) playRendered();
        },
        { once: true },
      );
    } else playRendered();
    return;
  }
  if (kind === "mask") {
    const i = data.indexOf(":"),
      id = data.slice(0, i);
    const mode = cutoutMode;
    cutoutMode = "";
    const mask = data.slice(i + 1);
    const bytes = atob(mask);
    if (!/[\x80-\xff]/.test(bytes))
      return toast("No subject found. Try another image.");
    change(() => {
      const o =
        current()?.id === id
          ? current()
          : project.layers.find((x) => x.id === id);
      if (o) {
        o.mask = mask;
        o.invert = false;
        if (mode) {
          project.transparent = mode !== "green";
          if (!project.transparent) project.bg = "#00ff00";
        }
      }
    });
    if (mode) cutoutNotice(mode);
    else
      completed(
        "Selection applied",
        "Use Green screen or Remove BG to change the background.",
      );
    return;
  }
  if (kind !== "picked") return;
  const items = JSON.parse(data),
    mode = pending || sessionStorage.pending;
  if (["Photo", "Collage", "Video"].includes(mode)) return create(mode, items);
  if (!project) return;
  change(() => {
    if (mode === "track" || mode === "watermark") section = "Tracks";
    if (mode === "relink") relink(current(), items[0]);
    if (mode === "images") {
      project.layers.push(...items.map(layer));
      selected = project.layers.length - items.length;
      if (project.kind === "Collage" && !project.free) grid(project);
    }
    if (mode === "background") {
      project.layers.unshift(layer(items[0]));
      selected++;
    }
    if (mode === "back") {
      current().back = items[0];
      current().key = true;
      current().maskRate = prefs.maskRate;
    }
    if (mode === "font") current().fontId = items[0].id;
    if (mode === "clips" || mode.startsWith("insert:")) {
      selected =
        mode === "clips"
          ? project.clips.length
          : Math.min(+mode.split(":")[1], project.clips.length);
      project.clips.splice(selected, 0, ...items);
      section = "Clips";
      clock = schedule()[selected].start;
    }
    if (mode === "watermark") {
      for (const item of items)
        project.tracks.push({
          ...item,
          type: "graphic",
          offset: clock,
          scale: 0.35,
          x: 0.6,
          y: 0.05,
          start: 0,
          end: 3000,
          duration: 3600000,
        });
      selected = project.clips.length + project.tracks.length - items.length;
    }
    if (mode === "track") {
      for (const item of items)
        project.tracks.push({
          ...item,
          offset: clock,
          x: 0.05,
          y: 0.05,
          scale: 0.45,
        });
      selected = project.clips.length + project.tracks.length - items.length;
    }
  });
}
window.addEventListener("error", (e) => {
  progress("");
  toast(e.message);
});
window.addEventListener("unhandledrejection", (e) => {
  progress("");
  toast(String(e.reason));
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && prefs.autosave) save();
});
const images = new Map(),
  fonts = new Set();
let drawing = false,
  queued = false;
let scheduled = false,
  brush = "Ink",
  ink = "#f1aa33",
  penSize = 5;
function grid(p) {
  const layers = p.layers.filter((x) => x.type === "image"),
    n = layers.length,
    cols = Math.ceil(Math.sqrt(n)),
    rows = Math.ceil(n / cols);
  layers.forEach((o, i) => {
    let row = Math.floor(i / cols),
      count = Math.min(cols, n - row * cols);
    Object.assign(o, {
      x: ((i % cols) + 0.5) / count,
      y: (row + 0.5) / rows,
      w: 1 / count,
      h: 1 / rows,
      scale: 1,
      rotation: 0,
    });
  });
  p.fill = true;
  p.free = false;
}
async function image(o, size, time = -1) {
  const url =
    "/media?id=" + o.id + "&size=" + size + "&time=" + Math.round(time);
  if (images.has(url)) return images.get(url);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    throw Error("Cannot decode " + o.name + ". Check access to the original.");
  }
  if (size <= 1440) {
    images.set(url, img);
    if (images.size > 6) images.delete(images.keys().next().value);
  }
  return img;
}
async function font(o) {
  if (!o.fontId) return o.font || "sans-serif";
  const name = "f" + o.fontId.replaceAll("-", "");
  if (!fonts.has(name)) {
    document.fonts.add(
      await new FontFace(name, "url(/font?id=" + o.fontId + ")").load(),
    );
    fonts.add(name);
  }
  return name;
}
function surface(w, h) {
  const c = el("canvas");
  c.width = w;
  c.height = h;
  return c;
}
function dimensions(long, ratio) {
  return ratio > 1
    ? [long, Math.max(1, Math.round(long / ratio))]
    : [Math.max(1, Math.round(long * ratio)), long];
}
let worker,
  jobId = 0;
const jobs = new Map();
function processPixels(data, settings, w, h) {
  if (!worker) {
    worker = new Worker("/pixels.js");
    worker.onmessage = ({ data: { id, result, error } }) => {
      const job = jobs.get(id);
      jobs.delete(id);
      if (error) job.reject(Error(error));
      else job.resolve(result);
    };
    worker.onerror = () => {
      for (const job of jobs.values())
        job.reject(
          Error("Unable to process pixels. Update Android System WebView."),
        );
      jobs.clear();
      worker.terminate();
      worker = null;
    };
  }
  return new Promise((resolve, reject) => {
    const id = jobId++;
    jobs.set(id, { resolve, reject });
    worker.postMessage({ data, settings, id }, [data.data.buffer]);
  });
}
// Reuse rasterized image pixels during transforms and ink strokes. Cache
// only preview tiles, never the full-resolution output.
const tiles = new Map();
function tileKey(o, p, w, h) {
  const { x, y, rotation, scale, flipX, flipY, opacity, blend, ...pixels } = o;
  return JSON.stringify([w, h, p.fill, pixels]);
}
async function paint(ctx, p, o, W, H, full) {
  if (o.matte?.length) {
    const tmp = surface(W, H),
      t = tmp.getContext("2d");
    await paint(t, p, { ...o, matte: null, blend: "source-over" }, W, H, full);
    const stencil = surface(W, H),
      m = stencil.getContext("2d");
    m.fillRect(0, 0, W, H);
    brushMask(m, o.matte, W, H);
    t.globalCompositeOperation = "destination-in";
    t.drawImage(stencil, 0, 0);
    ctx.save();
    ctx.globalCompositeOperation = o.blend;
    ctx.drawImage(tmp, 0, 0);
    ctx.restore();
    return;
  }
  const w = Math.max(1, Math.round(W * o.w - (W * p.gap) / 100)),
    h = Math.max(1, Math.round(H * o.h - (H * p.gap) / 100));
  const unit = Math.min(W, H) / 100;
  ctx.save();
  ctx.globalAlpha = o.opacity;
  ctx.globalCompositeOperation = o.blend;
  ctx.translate(W * o.x, H * o.y);
  ctx.rotate((o.rotation * Math.PI) / 180);
  ctx.scale(o.scale * (o.flipX ? -1 : 1), o.scale * (o.flipY ? -1 : 1));
  if (o.type === "image") {
    const key = full ? null : tileKey(o, p, w, h);
    let tile = tiles.get(key);
    if (!tile) {
      const img = await image(o, full ? Math.max(W, H) : 1024);
      const iw = img.width,
        ih = img.height;
      const crop = o.crop || [0, 0, 1, 1],
        cw = iw * crop[2],
        ch = ih * crop[3];
      const s = (p.fill ? Math.max : Math.min)(w / cw, h / ch);
      const dw = Math.round(cw * s),
        dh = Math.round(ch * s);
      tile = surface(w, h);
      const t = tile.getContext("2d", { willReadFrequently: true });
      t.filter = "hue-rotate(" + (o.hue || 0) + "deg)";
      t.transform(
        1,
        (o.skewY || 0) / 100,
        (o.skewX || 0) / 100,
        0 + 1,
        (-h * (o.skewX || 0)) / 200,
        (-w * (o.skewY || 0)) / 200,
      );
      t.drawImage(
        img,
        iw * crop[0],
        ih * crop[1],
        cw,
        ch,
        (w - dw) / 2,
        (h - dh) / 2,
        dw,
        dh,
      );
      t.resetTransform();
      t.filter = "none";
      if (o.repairs) {
        for (const [u, v, dx, dy, r] of o.repairs) {
          const radius = r * Math.min(w, h);
          t.save();
          t.beginPath();
          t.arc(u * w, v * h, radius, 0, Math.PI * 2);
          t.clip();
          t.drawImage(tile, dx * w, dy * h);
          t.restore();
        }
      }
      if (
        o.hsl ||
        o.mask ||
        o.rgb ||
        o.region ||
        adjustments.some(([key]) => o[key])
      ) {
        const fixed = { ...o };
        if (o.mask) {
          const guide = surface(256, 256).getContext("2d");
          guide.drawImage(img, 0, 0, 256, 256);
          fixed.maskGeometry = {
            crop,
            dw,
            dh,
            guide: guide.getImageData(0, 0, 256, 256).data,
          };
        }
        t.putImageData(
          await processPixels(t.getImageData(0, 0, w, h), fixed, w, h),
          0,
          0,
        );
      }
      if (key && tileKey(o, p, w, h) === key) {
        if (tiles.size >= 5) tiles.delete(tiles.keys().next().value);
        tiles.set(key, tile);
      }
    }
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, (Math.min(w, h) * p.radius) / 100);
    ctx.clip();
    ctx.drawImage(tile, -w / 2, -h / 2);
    if (o.border) {
      ctx.strokeStyle = o.color || "#ffffff";
      ctx.lineWidth = o.border * unit * 2;
      ctx.stroke();
    }
    if (full) tile.width = 1;
  } else if (o.type === "ink") {
    ctx.strokeStyle = o.color;
    ctx.lineWidth = (o.size * unit) / 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (o.points.length === 1)
      ctx.moveTo((o.points[0][0] - 0.5) * W + 0.01, (o.points[0][1] - 0.5) * H);
    for (const [x, y] of o.points) ctx.lineTo((x - 0.5) * W, (y - 0.5) * H);
    ctx.stroke();
  } else {
    ctx.fillStyle = o.color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.letterSpacing = ((o.spacing || 0) * unit) / 10 + "px";
    ctx.font =
      (o.italic ? "italic " : "") +
      (o.bold ? "bold " : "") +
      o.size * unit +
      "px " +
      (await font(o));
    if (o.outline) {
      ctx.strokeStyle = "#141414";
      ctx.lineWidth = (o.outline * unit) / 4;
      ctx.strokeText(o.text, 0, 0, W * 0.95);
    }
    ctx.fillText(o.text, 0, 0, W * 0.95);
  }
  ctx.restore();
}
async function photo(p, out, full = false) {
  const ctx = out.getContext("2d");
  if (!p.transparent) {
    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, out.width, out.height);
  }
  for (const o of p.layers) await paint(ctx, p, o, out.width, out.height, full);
}
function draw(stopPlayback = true) {
  if (stopPlayback && video()) {
    stopTimeline();
    const player = $("video");
    player.releaseLive?.();
    player.pause();
    player.onloadedmetadata = player.onloadeddata = null;
    player.hidden = true;
    player.style.filter = "";
    player.ontimeupdate = null;
  }
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(async () => {
    scheduled = false;
    if (!project) return;
    if (drawing) {
      queued = true;
      return;
    }
    drawing = true;
    try {
      const p = project,
        c = $("canvas"),
        temp = surface(...dimensions(900, p.ratio));
      if (video()) await storyboard(temp);
      else await photo(p, temp);
      // A newer gesture queues the next frame. Still present this one.
      if (project !== p || !c.isConnected) return;
      c.toggleAttribute("data-clear", !!p.transparent);
      if (c.width !== temp.width || c.height !== temp.height) {
        c.width = temp.width;
        c.height = temp.height;
      } else c.getContext("2d").clearRect(0, 0, c.width, c.height);
      c.getContext("2d").drawImage(temp, 0, 0);
      c.dataset.ready = "yes";
      autosave();
    } finally {
      drawing = false;
      if (queued) {
        queued = false;
        // A deferred storyboard refresh must not interrupt playback.
        draw(false);
      }
    }
  });
}
function localPoint(o, [x, y]) {
  const a = (-o.rotation * Math.PI) / 180,
    dx = ((x - o.x) * project.ratio) / o.scale,
    dy = (y - o.y) / o.scale;
  return [
    0.5 +
      (dx * Math.cos(a) - dy * Math.sin(a)) /
        (project.ratio * (o.w - project.gap / 100) * (o.flipX ? -1 : 1)),
    0.5 +
      (dy * Math.cos(a) + dx * Math.sin(a)) /
        ((o.h - project.gap / 100) * (o.flipY ? -1 : 1)),
  ];
}
function gestures(c) {
  const pointers = new Map();
  let distance = 0,
    path,
    origin,
    offset;
  const point = (e) => {
    let r = c.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  c.onpointerdown = (e) => {
    c.setPointerCapture(e.pointerId);
    const p = point(e);
    if (!pointers.size) {
      checkpoint();
      if (section === "Repair" && current()?.type === "image") {
        const point = localPoint(current(), p);
        if (!origin) {
          origin = point;
          toast("Now brush over the object to cover it.");
          return;
        }
        offset = [point[0] - origin[0], point[1] - origin[1]];
        current().repairs ??= [];
        current().repairs.push([...point, ...offset, penSize / 100]);
        draw();
      } else if (section === "Expert" && current()?.region === "Brush") {
        const o = current();
        o.selection ??= [];
        path = { width: penSize / 50, points: [] };
        o.selection.push(path);
        path.points.push(localPoint(o, p));
      } else if (section === "Draw") {
        path = layer({
          type: "ink",
          name: brush,
          color: ink,
          size: penSize,
          points: [p],
          blend: brush === "Erase" ? "destination-out" : "source-over",
        });
        selected = project.layers.push(path) - 1;
        draw();
      } else if (project.kind === "Collage") {
        const i = project.layers.findLastIndex(
          (o) =>
            Math.abs(p[0] - o.x) < (o.w * o.scale) / 2 &&
            Math.abs(p[1] - o.y) < (o.h * o.scale) / 2,
        );
        if (i >= 0) selected = i;
      }
    }
    pointers.set(e.pointerId, p);
  };
  c.onpointermove = (e) => {
    if (!pointers.has(e.pointerId) || !current()) return;
    const p = point(e),
      old = pointers.get(e.pointerId),
      o = current();
    pointers.set(e.pointerId, p);
    if (offset) o.repairs.push([...localPoint(o, p), ...offset, penSize / 100]);
    else if (path) {
      const events = e.getCoalescedEvents?.() || [];
      for (const sample of events.length ? events : [e]) {
        const q = point(sample);
        path.points.push(path.width ? localPoint(o, q) : q);
      }
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()],
        d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (distance) o.scale = clamp((o.scale * d) / distance, 0.04, 8);
      distance = d;
    } else {
      o.x += p[0] - old[0];
      o.y += p[1] - old[1];
    }
    draw();
  };
  c.onpointerup = c.onpointercancel = (e) => {
    pointers.delete(e.pointerId);
    distance = 0;
    if (!pointers.size) {
      if (offset) origin = null;
      offset = null;
      path = null;
      refresh();
      autosave();
    }
  };
}
const basic = [
  ["brightness", "Brightness"],
  ["contrast", "Contrast"],
  ["saturation", "Saturation"],
  ["exposure", "Exposure", -3, 3, 0.1],
  ["temperature", "Warmth"],
  ["tint", "Tint"],
  ["highlights", "Highlights"],
  ["shadows", "Shadows"],
];
const expert = [
  ["whites", "Whites"],
  ["blacks", "Blacks"],
  ["vibrance", "Vibrance"],
  ["hue", "Hue", -180, 180],
  ["red", "Red"],
  ["green", "Green"],
  ["blue", "Blue"],
  ["curve", "Midtone curve"],
  ["sharp", "Sharpen", 0, 160],
  ["noise", "Smooth", 0, 100],
  ["blur", "Blur", 0, 30],
  ["vignette", "Vignette", 0, 100],
  ["grain", "Grain", 0, 100],
  ["bloom", "Bloom", 0, 100],
  ["clarity", "Clarity"],
  ["texture", "Texture"],
  ["dehaze", "Dehaze"],
  ["perspectiveX", "Perspective X", -70, 70],
  ["perspectiveY", "Perspective Y", -70, 70],
  ["lens", "Lens distortion", -60, 60],
  ["fringe", "Color fringe", -25, 25],
  ["skewX", "Horizontal skew", -50, 50],
  ["skewY", "Vertical skew", -50, 50],
];
const adjustments = [...basic, ...expert];
function addText(existing = null, isMovie = false) {
  const o = existing || {},
    items = [
      ["text", "Text or emoji", o.text || "✦"],
      ["color", "Color", o.color || "#ffffff", "color"],
      ["size", "Size", o.size || 12, { min: 1, max: 100 }],
      [
        "font",
        "Typeface",
        o.font || "sans-serif",
        ["sans-serif", "serif", "monospace", "cursive"],
      ],
      ["bold", "Bold", o.bold || false],
      ["italic", "Italic", o.italic || false],
      ["spacing", "Tracking", o.spacing || 0, { min: -4, max: 25 }],
      ["outline", "Outline", o.outline || 0, { max: 10 }],
    ];
  fields("Text, shape or sticker", items, (v) =>
    change(() => {
      if (existing) Object.assign(existing, v);
      else if (isMovie) {
        project.tracks.push({
          ...v,
          type: "text",
          name: v.text,
          start: 0,
          end: 3000,
          duration: 3600000,
          scale: 1,
          x: 0,
          y: 0,
          offset: clock,
        });
        selected = project.clips.length + project.tracks.length - 1;
      } else
        selected =
          project.layers.push(layer({ ...v, name: v.text, type: "text" })) - 1;
    }),
  );
}
function photoTools(box) {
  const o = current();
  if (section === "Canvas") return canvasTools(box);
  if (section === "Draw") {
    box.append(
      row(
        btn("Ink", () => (brush = "Ink")),
        btn("Erase", () => (brush = "Erase")),
        btn("Brush settings", () =>
          fields(
            "Drawing",
            [
              ["color", "Ink", ink, "color"],
              ["size", "Width", penSize, { min: 1, max: 60 }],
            ],
            (v) => {
              ink = v.color;
              penSize = v.size;
            },
          ),
        ),
      ),
      el(
        "p",
        "",
        "Draw directly on the canvas. Each stroke is an editable layer.",
      ),
    );
    return;
  }
  if (section === "Layers") {
    const list = el("nav");
    project.layers.forEach((x, i) =>
      list.append(
        btn(
          i + 1 + " " + x.name.slice(0, 14),
          () => {
            selected = i;
            refresh();
          },
          i === selected ? "active" : "pill",
        ),
      ),
    );
    box.append(
      list,
      row(
        btn("＋ Image", () => pick("image", "images")),
        btn("＋ Text", () => addText()),
        btn("Stickers & shapes", () => swatches(false)),
      ),
    );
    if (!o) return;
    box.append(row(btn("Paint mask", () => sourceEditor(o, "Mask"))));
    if (o.type === "image")
      box.append(
        row(
          btn("Relink source", () => pick("image", "relink")),
          btn("Original source", () =>
            change(() => {
              if (o.originalId) {
                o.id = o.originalId;
                delete o.originalId;
                delete o.mask;
              }
            }),
          ),
        ),
      );
    box.append(
      row(
        btn("Raise", () =>
          change(() => {
            if (selected < project.layers.length - 1)
              project.layers.splice(
                selected + 1,
                0,
                project.layers.splice(selected++, 1)[0],
              );
          }),
        ),
        btn("Lower", () =>
          change(() => {
            if (selected)
              project.layers.splice(
                selected - 1,
                0,
                project.layers.splice(selected--, 1)[0],
              );
          }),
        ),
        btn("Duplicate", () =>
          change(() => (selected = project.layers.push(clone(o)) - 1)),
        ),
        btn("Delete", () => change(() => project.layers.splice(selected, 1))),
        btn("Blend mode", () =>
          fields(
            "Layer",
            [
              [
                "blend",
                "Blend",
                o.blend,
                [
                  "source-over",
                  "multiply",
                  "screen",
                  "overlay",
                  "soft-light",
                  "darken",
                  "lighten",
                  "difference",
                ],
              ],
            ],
            (v) => change(() => Object.assign(o, v)),
          ),
        ),
      ),
    );
    if (o.type === "text")
      box.append(
        row(
          btn("Edit text", () => addText(o)),
          btn("Import font", () => pick("font", "font")),
        ),
      );
    slider(box, o, "opacity", "Opacity", 0, 1, 1, 0.01);
    slider(box, o, "scale", "Scale", 0.05, 5, 1, 0.01);
    slider(box, o, "rotation", "Angle", -180, 180);
    if (o.type === "image") slider(box, o, "border", "Border", 0, 20);
    return;
  }
  if (!o || o.type !== "image") {
    box.append(
      row(
        btn("Add image", () => pick("image", "images")),
        btn("Add text", () => addText()),
      ),
    );
    return;
  }
  if (section === "Repair") {
    box.append(
      el(
        "p",
        "",
        "Clone stamp. Tap a clean source, then paint over an unwanted area. Choose a new source for each stroke.",
      ),
      row(
        btn("AI restore 3×", () => {
          progress("Restoring image…", true);
          Studio.enhance(o.id, "restore", "");
        }),
        btn(Studio.hasRepair() ? "Remove object" : "Load MI-GAN model", () =>
          Studio.hasRepair()
            ? sourceEditor(o, "Remove object")
            : Studio.pick("model"),
        ),
        btn("Brush size", () =>
          fields(
            "Clone stamp",
            [["size", "Radius (%)", penSize, { min: 1, max: 40 }]],
            (v) => (penSize = v.size),
          ),
        ),
        btn("Clear repairs", () => change(() => delete o.repairs)),
      ),
    );
    return;
  }
  if (section === "Person") {
    box.append(
      row(
        btn("Select objects", () => selectObject(o)),
        btn("Remove BG", () => cutout(o, "clear")),
        btn("Green screen", () => cutout(o, "green")),
        btn("Add backdrop", () => pick("image", "background")),
        btn("Invert", () => change(() => (o.invert = !o.invert))),
        btn("Clear mask", () => change(() => delete o.mask)),
      ),
    );
    slider(box, o, "edge", "Mask edge", -8, 8);
    slider(box, o, "feather", "Feather", 0, 8);
    slider(box, o, "spill", "Spill correction", 0, 1, 0, 0.05);
    return;
  }
  if (section === "Basic" || section === "Filters") {
    if (section === "Basic")
      return box.append(
        row(
          btn("Drag crop", () => sourceEditor(o, "Crop")),
          btn("Numeric crop", () => crop(o)),
          btn("Rotate 90°", () =>
            change(() => {
              o.rotation = (o.rotation + 90) % 360;
              if (project.layers.length === 1) {
                project.ratio = 1 / project.ratio;
                [o.w, o.h] = [o.h / project.ratio, o.w * project.ratio];
              }
            }),
          ),
          btn("Flip X", () => change(() => (o.flipX = !o.flipX))),
          btn("Flip Y", () => change(() => (o.flipY = !o.flipY))),
        ),
      );
    const presets = row(
      btn("Auto", async () => {
        const sample = surface(96, 96),
          ctx = sample.getContext("2d");
        ctx.drawImage(await image(o, 160), 0, 0, 96, 96);
        const d = ctx.getImageData(0, 0, 96, 96).data;
        let mean = 0;
        for (let i = 0; i < d.length; i += 4)
          mean += (d[i] + 2 * d[i + 1] + d[i + 2]) / d.length;
        change(() => {
          o.brightness = clamp(Math.round((125 - mean) * 0.45), -45, 45);
          o.contrast = 8;
          o.vibrance = 16;
        });
      }),
    );
    for (const [label, values] of Object.entries({
      Original: {},
      Portrait: { temperature: 10, shadows: 18, vibrance: 15 },
      Film: { grain: 16, contrast: 18, blacks: 16, saturation: -15 },
      Mono: { saturation: -100, contrast: 20 },
      Ocean: { temperature: -18, vibrance: 24 },
    }))
      presets.append(
        btn(label, () =>
          change(() => {
            for (const [k] of adjustments) delete o[k];
            delete o.rgb;
            delete o.region;
            delete o.hsl;
            Object.assign(o, values);
          }),
        ),
      );
    presets.className = "looks";
    const filters = [
      "brightness(1.12)",
      "none",
      "sepia(.25)",
      "contrast(1.25) saturate(.6)",
      "grayscale(1)",
      "hue-rotate(25deg)",
    ];
    [...presets.children].forEach((b, i) => {
      const img = el("img");
      img.src = "/media?id=" + o.id + "&size=160&time=-1";
      img.style.filter = filters[i];
      b.prepend(img);
    });
    box.append(presets);
    return;
  }
  if (section === "Expert")
    box.append(
      row(
        btn("HSL mixer", () => hslEditor(o)),
        btn("Selection · " + (o.region || "All"), () =>
          fields(
            "Apply adjustments to",
            [
              [
                "region",
                "Region",
                o.region || "All",
                [
                  "All",
                  "Brush",
                  "Radial",
                  "Linear",
                  "Color",
                  "Shadows",
                  "Highlights",
                  "Skin tones",
                ],
              ],
              ["range", "Color sample", o.range || "#ff0000", "color"],
              [
                "tolerance",
                "Color tolerance",
                o.tolerance || 120,
                { min: 1, max: 442 },
              ],
            ],
            (v) => change(() => Object.assign(o, v)),
          ),
        ),
      ),
    );
  if (section === "Expert") {
    if (o.region === "Brush")
      box.append(
        el(
          "p",
          "",
          "Paint over the image to restrict adjustments to your strokes.",
        ),
        row(btn("Clear strokes", () => change(() => (o.selection = [])))),
      );
    const curves = row();
    ["Red", "Green", "Blue"].forEach((name, j) =>
      curves.append(
        btn(name + " curve", () => {
          const points = o.rgb?.[j] || [64, 128, 192];
          fields(
            name + " curve",
            points.map((v, i) => [
              String(i),
              "Input " + [64, 128, 192][i],
              v,
              { max: 255 },
            ]),
            (v) =>
              change(() => {
                o.rgb ??= {};
                o.rgb[j] = Object.values(v);
              }),
          );
        }),
      ),
    );
    box.append(curves);
  }
  for (const [k, label, min = -100, max = 100, step = 1] of section === "Light"
    ? basic
    : expert)
    slider(box, o, k, label, min, max, 0, step);
}
function crop(o) {
  const [x, y, w, h] = o.crop || [0, 0, 1, 1];
  fields(
    "Crop by percentage",
    [
      ["x", "Left", Math.round(x * 100), { max: 99 }],
      ["y", "Top", Math.round(y * 100), { max: 99 }],
      ["w", "Width", Math.round(w * 100), { min: 1, max: 100 }],
      ["h", "Height", Math.round(h * 100), { min: 1, max: 100 }],
    ],
    (v) => {
      if (v.x + v.w > 100 || v.y + v.h > 100)
        return toast("The crop exceeds the source.");
      change(() => {
        o.crop = [v.x / 100, v.y / 100, v.w / 100, v.h / 100];
        if (project.layers.length === 1)
          project.ratio = ((o.w0 / o.h0) * v.w) / v.h;
      });
    },
  );
}
function lengthMs(c) {
  const a = c.speed || 1,
    b = c.rampEnd || a,
    len = c.end - (c.start || 0);
  return Math.abs(a - b) < 0.00001
    ? len / a
    : (len * Math.log(b / a)) / (b - a);
}
function sourceTime(c, t) {
  const a = c.speed || 1,
    b = c.rampEnd || a,
    k = (b - a) / (c.end - (c.start || 0));
  return Math.abs(a - b) < 0.00001 ? t * a : (a * Math.expm1(t * k)) / k;
}
function schedule() {
  let end = 0;
  return project.clips.map((c, i) => {
    const overlap =
      i && c.transition && c.transition !== "cut"
        ? Math.min(
            (c.transitionTime || 0) * 1000,
            lengthMs(c) / 2,
            lengthMs(project.clips[i - 1]) / 2,
          )
        : 0;
    const start = end - overlap;
    end = start + lengthMs(c);
    return { c, start, end };
  });
}
async function storyboard(canvas) {
  const ctx = canvas.getContext("2d"),
    p = project,
    W = canvas.width,
    H = canvas.height;
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, W, H);
  const plan = schedule(),
    active = plan.findLast((x) => x.start <= clock) || plan[0];
  if (!active) return;
  for (const { c, start, end } of [
    active,
    ...p.tracks.map((c) => ({
      c,
      start: c.offset,
      end: c.offset + lengthMs(c),
    })),
  ]) {
    if (c.type === "audio" || clock < start || clock > end) continue;
    const s = c.scale || 1;
    ctx.save();
    const position = positionAt(c, clock);
    ctx.translate((position.x || 0) * W, (position.y || 0) * H);
    ctx.scale(s, s);
    ctx.globalAlpha = c.opacity ?? 1;
    if (c.type === "graphic") {
      const img = await image(c, 720),
        scale = Math.min(W / img.width, H / img.height);
      ctx.drawImage(
        img,
        (W - img.width * scale) / 2,
        (H - img.height * scale) / 2,
        img.width * scale,
        img.height * scale,
      );
    } else if (c.type === "text")
      await paint(
        ctx,
        { gap: 0 },
        layer({ ...c, x: 0.5, y: 0.5, scale: 1, rotation: 0 }),
        W,
        H,
        true,
      );
    else {
      const t = clamp(
        sourceTime(c, clock - start),
        0,
        Math.max(0, c.end - (c.start || 0) - 1),
      );
      const img = await image(
        c,
        720,
        Math.max(0, c.reverse ? c.end - 1 - t : (c.start || 0) + t),
      );
      const flip = c.rotation % 180 === 90;
      const scale =
        (p.fill ? Math.max : Math.min)(
          (flip ? H : W) / img.width,
          (flip ? W : H) / img.height,
        ) /
        (1 - (c.crop || 0));
      ctx.filter =
        "brightness(" +
        (1 + (c.brightness || 0)) +
        ") contrast(" +
        (1 + (c.contrast || 0)) +
        ") saturate(" +
        (1 + (c.sat || 0)) +
        ") blur(" +
        (c.blur || 0) +
        "px)";
      ctx.translate(W / 2, H / 2);
      ctx.rotate(((c.rotation || 0) * Math.PI) / 180);
      ctx.drawImage(
        img,
        (-img.width * scale) / 2,
        (-img.height * scale) / 2,
        img.width * scale,
        img.height * scale,
      );
    }
    ctx.restore();
  }
}
// Keep the original time scale throughout a gesture. Commit once on release,
// so one undo reverses the whole trim and cancellation never changes the source.
function trimHandles(sheet, c, left, width, start, track, needle, time) {
  const duration = lengthMs(c),
    span = c.end - (c.start || 0);
  if (span < 80 || duration <= 0) return;
  const shade = el("div", "trimShade");
  sheet.append(shade);
  for (const leading of [true, false]) {
    const grip = btn("", () => {}, "grip " + (leading ? "in" : "out"));
    grip.setAttribute("aria-label", leading ? "Trim start" : "Trim end");
    const edge = left + (leading ? 0 : width);
    grip.style.left = edge + "px";
    sheet.append(grip);
    let drag;
    function update(e) {
      if (!drag || drag.id !== e.pointerId) return;
      let dx = e.clientX - drag.x;
      if (Math.abs(dx) < 3 && !drag.moved) return;
      drag.moved = true;
      const t = (leading ? 0 : duration) + (dx * duration) / width;
      const low = c.start || 0,
        high = c.end;
      const startSide = leading !== !!c.reverse;
      const source =
        sourceTime(c, clamp(t, 0, duration)) +
        Math.min(0, t) * (c.speed || 1) +
        Math.max(0, t - duration) * (c.rampEnd || c.speed || 1);
      const raw = c.reverse ? high - source : low + source;
      const point = clamp(
        Math.round(raw),
        startSide ? 0 : low + 80,
        startSide ? high - 80 : c.duration,
      );
      const next = { ...c, [startSide ? "start" : "end"]: point };
      if (c.rampEnd && point >= low && point <= high) {
        const speed = c.speed || 1;
        next[leading ? "speed" : "rampEnd"] =
          speed +
          ((c.rampEnd - speed) * (c.reverse ? high - point : point - low)) /
            span;
      }
      const remaining = lengthMs(next);
      if (track && leading)
        next.offset = Math.max(0, Math.round(start + duration - remaining));
      drag.next = next;
      const boundary = leading ? duration - remaining : remaining;
      const x = clamp(
        left + (boundary * width) / duration,
        12,
        sheet.offsetWidth - 12,
      );
      grip.style.left = needle.style.left = x + "px";
      shade.style.left = Math.min(x, edge) + "px";
      shade.style.width = Math.abs(edge - x) + "px";
      shade.hidden = false;
      grip.dataset.value = (remaining / 1000).toFixed(2) + "s";
      time.textContent = grip.dataset.value;
      clock = start + clamp(boundary, 0, Math.max(0, duration - 1));
      draw();
    }
    grip.onpointerdown = (e) => {
      if (!e.isPrimary) return;
      drag = { id: e.pointerId, x: e.clientX, clock };
      grip.setPointerCapture(e.pointerId);
    };
    grip.onpointermove = update;
    grip.onpointerup = (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      update(e);
      const { next, clock: old } = drag;
      drag = null;
      if (!next) {
        clock = old;
        return;
      }
      change(() => {
        Object.assign(c, next);
        const anchor = track ? c.offset : schedule()[selected].start;
        clock = anchor + (leading ? 0 : Math.max(0, lengthMs(c) - 1));
      });
    };
    grip.onlostpointercapture = () => {
      if (drag) {
        clock = drag.clock;
        drag = null;
        timeline();
        draw();
      }
    };
  }
}
// The transport uses project milliseconds, including transition overlaps.
// Straight cuts stream directly. Composites use the full rendered edit.
let previewKey = "",
  previewRequest = "",
  playback = null;
function movieKey() {
  return JSON.stringify(project, (key, value) =>
    key === "peaks" ? undefined : value,
  );
}
function playIcon() {
  const b = $(".transport .playToggle");
  if (!b) return;
  const playing = !!playback && !playback.player.paused;
  b.querySelector("path").setAttribute("d", glyphs[playing ? "Pause" : "Play"]);
  b.querySelector("span").textContent = playing ? "Pause" : "Play";
  b.setAttribute("aria-label", playing ? "Pause" : "Play");
}
function stopTimeline() {
  if (!playback) return;
  const { player, frame } = playback;
  playback = null;
  cancelAnimationFrame(frame);
  player.onended =
    player.onerror =
    player.onloadedmetadata =
    player.onloadeddata =
      null;
  player.ontimeupdate = null;
  player.releaseLive?.();
  player.pause();
  playIcon();
}
function syncClock(session) {
  const { player, part, plan } = session;
  if (player.readyState < 1 || player.seeking) return;
  const ms = player.currentTime * 1000;
  clock = clamp(
    part ? part.start + (ms - (part.c.start || 0)) / (part.c.speed || 1) : ms,
    0,
    plan.at(-1).end - 1,
  );
  const active = plan.findLastIndex((p) => p.start <= clock);
  if (active >= 0 && selected !== active && selected < plan.length) {
    selected = active;
    refresh(false);
  }
  $(".transport")?.sync?.();
}
function followPlayer(player, plan, part = null) {
  const session = { player, plan, part, frame: 0 };
  playback = session;
  function finish() {
    if (playback !== session) return;
    const next = part && plan[plan.indexOf(part) + 1];
    if (next) {
      clock = next.start;
      liveClip(next.c, plan, next);
      return;
    }
    clock = plan.at(-1).end - 1;
    stopTimeline();
    $(".transport")?.sync?.();
  }
  function frame() {
    if (playback !== session) return;
    if (
      part &&
      !player.seeking &&
      player.readyState >= 2 &&
      player.currentTime * 1000 >= part.c.end
    ) {
      finish();
      return;
    }
    syncClock(session);
    session.frame = requestAnimationFrame(frame);
  }
  player.onended = finish;
  player.onplaying = () => {
    if (playback === session) playIcon();
  };
  player.addEventListener("pause", playIcon, { once: true });
  session.frame = requestAnimationFrame(frame);
  playIcon();
}
function playRendered() {
  stopTimeline();
  const player = $("video"),
    plan = schedule();
  player.hidden = false;
  player.controls = true;
  player.style.filter = "";
  player.playbackRate = 1;
  player.volume = 1;
  player.onerror = () => {
    stopTimeline();
    previewKey = "";
    toast("Preview unavailable. Try Play again.");
  };
  player.onloadedmetadata = () => {
    player.currentTime = Math.min(clock / 1000, player.duration);
    followPlayer(player, plan);
    player.play().catch(() => toast("Press Play"));
  };
  player.src = "/preview.mp4?" + Date.now();
}
function toggleTimeline() {
  if (!video() || busy) return;
  if (playback) {
    const { player } = playback;
    if (!player.paused) {
      player.pause();
      syncClock(playback);
      playIcon();
    } else player.play().catch(() => toast("Playback unavailable"));
    return;
  }
  const plan = schedule();
  if (!plan.length) return;
  if (clock >= plan.at(-1).end - 40) clock = 0;
  if (previewKey && previewKey === movieKey()) return playRendered();
  const simple =
    !project.tracks.length &&
    !project.fill &&
    project.clips.every(
      (c) =>
        !c.key &&
        !c.rampEnd &&
        !c.reverse &&
        !c.crop &&
        !c.fade &&
        !c.audioFade &&
        !c.rotation &&
        !c.glitch &&
        !c.stabilize &&
        !c.clean &&
        (c.volume ?? 1) <= 1 &&
        (!c.transition || c.transition === "cut") &&
        Math.abs(c.w / c.h - project.ratio) < 0.01,
    );
  if (simple) {
    const part = plan.findLast((p) => p.start <= clock);
    liveClip(part.c, plan, part);
  } else
    renderMovie(true).catch((e) => {
      progress("");
      toast(e.message);
    });
}
function splitHere(layerOnly = false) {
  if (playback) {
    playback.player.pause();
    syncClock(playback);
    playIcon();
  }
  const base = !layerOnly,
    items = base ? project.clips : project.tracks;
  const i = base
    ? schedule().findLastIndex((p) => p.start <= clock)
    : selected - project.clips.length;
  const c = items[i];
  if (!c) return;
  const t = Math.round(
    sourceTime(c, clock - (base ? schedule()[i].start : c.offset)),
  );
  const point = c.reverse ? c.end - t : (c.start || 0) + t;
  if (point - (c.start || 0) < 80 || c.end - point < 80)
    return toast("Move the playhead inside the selected clip.");
  change(() => {
    const next = { ...c, transition: "cut" };
    if (c.rampEnd) {
      next.speed = c.rampEnd =
        (c.speed || 1) +
        ((c.rampEnd - (c.speed || 1)) * t) / (c.end - (c.start || 0));
    }
    if (c.reverse) {
      next.end = point;
      c.start = point;
    } else {
      next.start = point;
      c.end = point;
    }
    if (!base) next.offset = clock;
    items.splice(i + 1, 0, next);
    selected = (base ? 0 : project.clips.length) + i + 1;
  });
}
function timeline() {
  const t = $(".timeline"),
    x = t.scrollLeft,
    y = t.scrollTop,
    plan = schedule(),
    len = plan.at(-1)?.end || 0;
  clock = clamp(clock, 0, Math.max(0, len - 1));
  t.replaceChildren();

  $(".transport")?.remove();
  const bar = el("div", "row transport"),
    slider = el("input"),
    time = el("small", "", (clock / 1000).toFixed(2) + "s");
  slider.type = "range";
  slider.min = 0;
  slider.max = Math.round(len);
  slider.value = clock;
  slider.oninput = () => {
    clock = +slider.value;
    for (const p of plan) if (Math.abs(p.start - clock) < 90) clock = p.start;
    time.textContent = (clock / 1000).toFixed(2) + "s";
    seek();
    draw();
  };
  const step = (direction) => {
    clock = Math.round(clock + (direction * 1000) / prefs.fps);
    timeline();
    draw();
  };
  bar.append(
    icon("Play", "Play", toggleTimeline),
    icon("Split", "Cut", () => splitHere()),
    icon("Back", "Previous frame", () => step(-1), true),
    slider,
    icon("Next", "Next frame", () => step(1), true),
    time,
  );
  const status = el("strong", "clipLabel", selectionLabel());

  bar.firstChild.classList.add("playToggle");
  bar.prepend(status);
  bar.sync = () => {
    slider.value = clock;
    time.textContent = (clock / 1000).toFixed(2) + "s";
    seek();
  };
  $(".body").after(bar);
  playIcon();
  const offsets = [24];
  const scale = Math.max(
    zoom,
    ((t.clientWidth - 56) * 1000) / Math.max(1, len),
  );
  for (let i = 0; i < plan.length; i++) {
    const duration = (plan[i + 1]?.start ?? len) - plan[i].start;
    offsets.push(offsets[i] + Math.max(112, (duration * scale) / 1000));
  }
  function px(ms) {
    const index = plan.findLastIndex((p) => p.start <= ms);
    if (index < 0) return 24;
    const start = plan[index].start,
      end = plan[index + 1]?.start ?? len;
    return (
      offsets[index] +
      ((ms - start) * (offsets[index + 1] - offsets[index])) /
        Math.max(1, end - start)
    );
  }
  const needle = el("div", "needle");
  function seek() {
    needle.style.left = px(clock) + "px";
    if (
      px(clock) > t.scrollLeft + t.clientWidth - 22 ||
      px(clock) < t.scrollLeft + 18
    )
      t.scrollLeft = px(clock) - t.clientWidth / 2;
  }
  const sheet = el("div", "sheet");
  sheet.style.width = offsets.at(-1) + 30 + "px";
  t.append(sheet);
  sheet.append(needle);
  // Use the same time boundaries for the ruler, thumbnail widths and playhead.
  const ruler = el("div", "ruler");
  sheet.append(ruler);
  function scrub(e) {
    if (!plan.length) return;
    const x = clamp(
      e.clientX - sheet.getBoundingClientRect().left,
      24,
      offsets.at(-1),
    );
    const i = Math.min(
      plan.length - 1,
      offsets.findLastIndex((left) => left <= x),
    );
    const fraction = (x - offsets[i]) / (offsets[i + 1] - offsets[i]);
    clock = Math.min(
      len - 1,
      plan[i].start + fraction * ((plan[i + 1]?.start ?? len) - plan[i].start),
    );
    slider.value = clock;
    time.textContent = (clock / 1000).toFixed(2) + "s";
    seek();
    draw();
  }
  ruler.onpointerdown = (e) => {
    ruler.setPointerCapture(e.pointerId);
    scrub(e);
  };
  ruler.onpointermove = (e) => {
    if (ruler.hasPointerCapture(e.pointerId)) scrub(e);
  };
  function selectAtPlayhead() {
    const i = plan.findLastIndex((p) => p.start <= clock);
    if (i >= 0 && selected < plan.length && selected !== i) {
      selected = i;
      refresh();
    }
  }
  ruler.onpointerup = selectAtPlayhead;
  slider.onchange = selectAtPlayhead;
  for (let i = 0; i < offsets.length; i++) {
    const plus = btn(
      "+",
      () => {
        pick("video", "insert:" + i);
        $("dialog h2").textContent =
          i === plan.length
            ? "Add at end"
            : i === 0
              ? "Insert at start"
              : "Insert before clip " + (i + 1);
      },
      "insert",
    );
    plus.setAttribute("aria-label", "Insert at position " + (i + 1));
    plus.style.left = offsets[i] + "px";
    sheet.append(plus);
    const stamp = el(
      "small",
      "stamp",
      ((plan[i]?.start ?? len) / 1000).toFixed(2) + "s",
    );
    stamp.style.left = offsets[i] - (i === plan.length ? 38 : 0) + "px";
    sheet.append(stamp);
  }
  let r = el("div", "track");
  sheet.append(r);
  const all = [...project.clips, ...project.tracks];
  all.forEach((c, i) => {
    const track = i >= project.clips.length;
    if (track) {
      r = el("div", "track");
      r.style.paddingLeft = px(c.offset) + "px";
      sheet.append(r);
    }
    const b = btn(
      (track ? c.type + " · " : "") +
        c.name +
        "  " +
        (lengthMs(c) / 1000).toFixed(1) +
        "s",
      (e) => {
        selected = i;
        const bounds = b.getBoundingClientRect();
        const fraction = e.detail
          ? clamp((e.clientX - bounds.left) / bounds.width, 0, 1)
          : 0;
        clock = track
          ? c.offset
          : plan[i].start +
            fraction * ((plan[i + 1]?.start ?? len) - plan[i].start);
        section = track ? "Tracks" : "Clips";
        refresh();
      },
      selected === i ? "active" : "",
    );
    const width = track
      ? Math.max(48, px(c.offset + lengthMs(c)) - px(c.offset))
      : offsets[i + 1] - offsets[i];
    b.style.width = width + "px";
    const label = el(
      "span",
      "clipName",
      (track ? "" : i + 1 + " · ") + b.textContent,
    );
    b.replaceChildren(label);
    if (!track || c.type === "video" || c.type === "graphic") {
      const frames = el("div", "film");
      b.prepend(frames);
      const count = Math.min(6, Math.ceil(width / 86));
      for (let n = 0; n < count; n++) {
        const img = el("img");
        img.loading = "lazy";
        const ms =
          c.type === "graphic"
            ? -1
            : Math.round(
                (c.start || 0) +
                  (c.end - (c.start || 0)) *
                    (c.reverse ? 1 - (n + 0.5) / count : (n + 0.5) / count),
              );
        img.src = "/media?id=" + c.id + "&size=160&time=" + ms;
        img.onerror = () => img.remove();
        frames.append(img);
      }
    }
    if (c.peaks) {
      const canvas = surface(512, 40),
        ctx = canvas.getContext("2d");
      ctx.fillStyle = selected === i ? "#c9efca" : "#41624e";
      for (let k = 0; k < 512; k++) {
        let point =
          ((c.start || 0) +
            (c.end - (c.start || 0)) * (c.reverse ? 1 - k / 512 : k / 512)) /
          c.duration;
        let size = Math.max(
          1,
          ((c.peaks[clamp(Math.floor(point * 512), 0, 511)] || 0) * 40) / 32768,
        );
        ctx.fillRect(k, 20 - size / 2, 1, size);
      }
      canvas.style.cssText =
        "display:block;width:100%;height:20px;touch-action:auto";
      b.append(canvas);
    }
    r.append(b);
    if (i === selected && c.type === "video")
      trimHandles(
        sheet,
        c,
        track ? px(c.offset) : offsets[i],
        width,
        track ? c.offset : plan[i].start,
        track,
        needle,
        time,
      );
  });
  t.scrollLeft = x;
  t.scrollTop = y;
  seek();
}
function trim(c) {
  const list = [
    ["start", "In (ms)", c.start || 0, { max: c.duration }],
    ["end", "Out (ms)", c.end, { max: c.duration }],
  ];
  if (selected >= project.clips.length)
    list.push([
      "offset",
      "Timeline start (ms)",
      c.offset || 0,
      { max: 86400000 },
    ]);
  fields("Timing", list, (v) => {
    if (v.end - v.start < 80) return toast("Keep at least 80 ms.");
    change(() => Object.assign(c, v));
  });
}
function videoTools(box) {
  const c = current(),
    base = selected < project.clips.length,
    items = base ? project.clips : project.tracks,
    i = base ? selected : selected - project.clips.length;
  if (section === "Canvas") return canvasTools(box);
  if (section === "Tracks") {
    box.append(
      row(
        btn("＋ Video", () => pick("video", "track")),
        btn("＋ Audio", () => pick("audio", "track")),
        btn("＋ Text", () => addText(null, true)),
        btn("Subtitles (.srt)", () => Studio.pick("srt")),
        btn("Save SRT", () => {
          const file = captionFile(project.tracks);
          if (file) Studio.saveCaptions(file);
          else toast("Add a text track first.");
        }),
        btn("Stickers", () => swatches(true)),
        btn("＋ Watermark", () => pick("image", "watermark")),
        btn(recording ? "Stop recording" : "Voice-over", () => {
          pending = "track";
          Studio.mic();
        }),
      ),
    );
  }
  if (section === "Clips") {
    box.append(
      row(
        btn("＋ Clips", () => pick("video", "clips")),
        btn("Zoom +", () => {
          zoom = Math.min(400, zoom * 1.5);
          timeline();
        }),
        btn("Zoom −", () => {
          zoom = Math.max(5, zoom / 1.5);
          timeline();
        }),
      ),
    );
  }
  if (!c) return;
  if (section === "Clips" || section === "Tracks") {
    const actions = row(
      btn("Trim / time", () => trim(c)),
      btn("Split", () => splitHere(!base)),
      btn("Duplicate", () =>
        change(() => {
          items.splice(i + 1, 0, clone(c));
          selected++;
        }),
      ),
      btn("Delete", () => {
        if (base && items.length === 1) return toast("Keep one main clip.");
        change(() => items.splice(i, 1));
      }),
    );
    for (const [title, dir] of [
      ["Earlier", -1],
      ["Later", 1],
    ])
      if (items[i + dir])
        actions.append(
          btn(title, () =>
            change(() => {
              items.splice(i + dir, 0, items.splice(i, 1)[0]);
              selected += dir;
            }),
          ),
        );
    if (c.rampEnd)
      actions.append(btn("Clear ramp", () => change(() => delete c.rampEnd)));

    if (base && lengthMs(c) > 600)
      actions.append(
        btn("Speed ramp", () =>
          fields(
            "Speed ramp",
            [
              [
                "from",
                "Starting speed",
                c.speed || 1,
                { min: 0.5, max: 2, step: 0.05 },
              ],
              [
                "to",
                "Ending speed",
                c.rampEnd || 1.5,
                { min: 0.5, max: 2, step: 0.05 },
              ],
            ],
            (v) =>
              change(() => {
                c.speed = v.from;
                c.rampEnd = v.to;
              }),
          ),
        ),
      );
    if (c.audio && c.type === "video")
      actions.append(
        btn("Extract audio", () =>
          change(() => {
            project.tracks.push({
              ...c,
              type: "audio",
              name: "Audio · " + c.name,
              offset: base ? schedule()[i].start : c.offset,
            });
            c.volume = 0;
          }),
        ),
      );
    if (c.type === "text")
      actions.append(
        btn("Edit text", () => addText(c, true)),
        btn("Font", () => pick("font", "font")),
        btn(c.animate ? "Remove fade" : "Fade text", () =>
          change(() => (c.animate = !c.animate)),
        ),
      );
    if (c.type !== "text")
      actions.append(
        btn("Relink", () =>
          pick(c.type === "graphic" ? "image" : c.type, "relink"),
        ),
      );
    box.append(actions);
    if (!base && c.type !== "audio") {
      box.append(
        row(
          btn("Keyframe (" + (c.keys?.length || 0) + ")", () => addKey(c)),
          btn("Clear motion", () => change(() => delete c.keys)),
        ),
      );
      for (const [k, label, min, max, v] of [
        ["x", "Horizontal", -1, 1, 0],
        ["y", "Vertical", -1, 1, 0],
        ["scale", "Size", 0.04, 2, 1],
        ["opacity", "Opacity", 0, 1, 1],
      ])
        slider(box, c, k, label, min, max, v, 0.01);
    }
    if (c.type === "video" || c.type === "audio")
      slider(box, c, "speed", "Speed", 0.5, 2, 1, 0.05);
    if (c.type === "audio" || (base && c.audio)) {
      box.append(
        row(
          btn("Read waveform", () => {
            progress("Reading audio…");
            Studio.waveform(c.id);
          }),
        ),
      );
      slider(box, c, "volume", "Volume", 0, 3, 1, 0.05);
      slider(box, c, "audioFade", "Audio fade (s)", 0, 5, 0, 0.1);
      box.append(
        row(
          btn(c.clean ? "Disable denoise" : "Reduce noise", () =>
            change(() => (c.clean = !c.clean)),
          ),
        ),
      );
    }
    return;
  }
  if (c.type !== "video")
    return box.append(el("p", "", "Select a video clip on the timeline."));
  if (section === "Person") {
    box.append(
      row(
        btn(c.key ? "Restore background" : "Green screen", () => {
          change(() => {
            c.key = !c.key;
            c.maskRate = prefs.maskRate;
            delete c.back;
          });
          if (c.key) {
            videoConfirm = true;
            renderMovie(true).catch((e) => {
              videoConfirm = false;
              progress("");
              toast(e.message);
            });
          }
        }),
        btn("Backdrop photo", () => pick("image", "back")),
        btn("Backdrop movie", () => pick("video", "back")),
      ),
      el("p", "", "Play the timeline to review the cutout."),
    );
    for (const [k, label, min, max, v, step] of [
      ["edge", "Mask edge", -6, 6, 0, 1],
      ["feather", "Feather", 0, 6, 0, 0.1],
      ["smooth", "Temporal smoothing", 0, 0.8, 0.2, 0.05],
      ["spill", "Spill correction", 0, 1, 0, 0.05],
    ])
      slider(box, c, k, label, min, max, v, step);
    return;
  }
  const actions = row(
    btn("Rotate", () =>
      change(() => (c.rotation = ((c.rotation || 0) + 90) % 360)),
    ),
  );
  for (const k of ["reverse", "glitch", "stabilize"])
    actions.append(
      btn((c[k] ? "✓ " : "") + k, () => change(() => (c[k] = !c[k]))),
    );
  if (base && i)
    actions.append(
      btn("Transition", () =>
        fields(
          "Transition from previous clip",
          [
            [
              "transition",
              "Style",
              c.transition || "cut",
              [
                "cut",
                "fade",
                "spin",
                "wipeleft",
                "slideleft",
                "zoomin",
                "hblur",
                "circleopen",
                "dissolve",
              ],
            ],
            [
              "transitionTime",
              "Seconds",
              c.transitionTime || 0.5,
              { min: 0.05, max: 10, step: 0.05 },
            ],
          ],
          (v) => change(() => Object.assign(c, v)),
        ),
      ),
    );
  box.append(actions);
  for (const [k, label, min, max] of [
    ["fade", "Fade (s)", 0, 4],
    ["crop", "Crop", 0, 0.9],
    ["brightness", "Brightness", -1, 1],
    ["contrast", "Contrast", -1, 1],
    ["sat", "Saturation", -1, 2],
    ["exposure", "Exposure", -3, 3],
    ["warmth", "Temperature", -0.5, 0.5],
    ["tint", "Tint", -0.5, 0.5],
    ["blur", "Blur", 0, 10],
    ["sharp", "Sharpness", 0, 3],
  ])
    slider(box, c, k, label, min, max, 0, 0.05);
}
async function renderMovie(proxy, output) {
  if (proxy) {
    stopTimeline();
    previewKey = "";
    previewRequest = movieKey();
  }
  if (!project.clips.length) return toast("Choose a clip.");
  progress("Preparing timeline…");
  const p = clone(project);
  p.output = output || {
    w: Math.max(2, Math.round((720 * p.ratio) / 2) * 2),
    h: 720,
    fps: 24,
    hardware: prefs.hardware,
  };
  for (const o of p.tracks.filter((x) =>
    ["text", "graphic"].includes(x.type),
  )) {
    const g = surface(...dimensions(1600, p.ratio));
    if (o.type === "graphic") {
      const img = await image(o, 1600),
        scale = Math.min(g.width / img.width, g.height / img.height);
      g.getContext("2d").drawImage(
        img,
        (g.width - img.width * scale) / 2,
        (g.height - img.height * scale) / 2,
        img.width * scale,
        img.height * scale,
      );
    } else
      await paint(
        g.getContext("2d"),
        { gap: 0 },
        layer({ ...o, x: 0.5, y: 0.5, scale: 1, opacity: 1 }),
        g.width,
        g.height,
        true,
      );
    o.graphic = g.toDataURL().split(",")[1];
  }
  Studio.render(JSON.stringify(p), proxy);
}
function qualityRate(size, fps) {
  const [normal, fast] = {
    720: [5, 8],
    1080: [10, 16],
    1440: [24, 40],
    2160: [48, 72],
  }[size] || [
    Math.max(5, Math.round(14 * (size / 1080) ** 2)),
    Math.max(8, Math.round(22 * (size / 1080) ** 2)),
  ];
  return Math.min(120, fps >= 50 ? fast : normal);
}
// Fit Screen to the physical display in the project's orientation. The
// editor viewport excludes system bars and uses CSS pixels, so it is not
// a reliable measure of the panel. Video codecs need even dimensions.
function outputSize(preset, ratio, movie) {
  const [short, long] = JSON.parse(Studio.screenPixels());
  const aspect = Math.max(ratio, 1 / ratio);
  const edge =
    preset === "screen" ? Math.min(short, long / aspect) : Number(preset);
  const unit = movie ? 2 : 1;
  const round = (value) => Math.max(unit, Math.round(value / unit) * unit);
  const pair = [round(edge * aspect), round(edge)];
  return ratio >= 1 ? pair : pair.reverse();
}
function exportMenu() {
  const ratio = project.ratio,
    movie = video();
  const presets = ["screen", "720", "1080", "1440", "2160", "custom"];
  const names = ["Screen", "HD", "Full HD", "HD/HQ 1440p", "4K", "Custom"];
  const [w, h] = outputSize("screen", ratio, movie);
  const limits = movie
    ? { min: 64, max: 8192, step: 2 }
    : { min: 1, max: 8192 };
  fields(
    movie ? "Export video" : "Export photo",
    [
      ["size", "Resolution", "screen", presets],
      ["w", "Width", w, limits],
      ["h", "Height", h, limits],
      ...(movie
        ? [
            ["fps", "FPS", prefs.fps, [24, 30, 60]],
            [
              "mbps",
              "Bitrate (Mbps)",
              qualityRate(Math.min(w, h), prefs.fps),
              { min: 1, max: 120 },
            ],
            [
              "codec",
              "Encoder",
              prefs.hardware ? "H.264 device" : "H.264 software",
              ["H.264 software", "H.264 device", "H.265 device"],
            ],
          ]
        : [
            [
              "format",
              "Format",
              project.transparent ? "png" : prefs.format,
              ["png", "jpg"],
            ],
            ["quality", "JPEG quality", prefs.quality, { min: 1, max: 100 }],
          ]),
    ],
    (v) =>
      movie
        ? renderMovie(false, {
            ...v,
            hevc: v.codec.startsWith("H.265"),
            hardware: v.codec.endsWith("device"),
          })
        : exportPhoto(v),
  );
  const form = modal.querySelector("form"),
    controls = form.elements,
    size = controls.namedItem("size");
  form.classList.add("exportForm");
  form.querySelector("button[type=submit] span").textContent = "Export";
  for (const [i, key] of presets.entries()) {
    size.options[i].text =
      key === "custom"
        ? names[i]
        : names[i] + " · " + outputSize(key, ratio, movie).join(" × ");
  }
  function bitrate() {
    controls.mbps.value = qualityRate(
      Math.min(+controls.w.value, +controls.h.value),
      +controls.fps.value,
    );
  }
  function resolution() {
    const custom = size.value === "custom";
    if (!custom)
      [controls.w.value, controls.h.value] = outputSize(
        size.value,
        ratio,
        movie,
      );
    for (const field of [controls.w, controls.h]) {
      field.parentElement.hidden = !custom;
      field.disabled = !custom;
    }
    if (movie) bitrate();
  }
  size.onchange = resolution;
  resolution();
  if (movie) {
    controls.fps.onchange = controls.w.onchange = controls.h.onchange = bitrate;
  } else {
    controls.format.onchange = () => {
      controls.quality.parentElement.hidden = controls.format.value === "png";
    };
    controls.format.onchange();
  }
}
async function exportPhoto(v) {
  if (v.w * v.h > 16000000)
    return toast("Choose up to 16 megapixels for this renderer.");
  progress("Rendering photo…");
  await new Promise((r) => setTimeout(r, 60));
  const canvas = surface(v.w, v.h),
    p = clone(project);
  if (v.format === "jpg") p.transparent = false;
  await photo(p, canvas, true);
  const date = new Date(),
    part = (x) => String(x).padStart(2, "0");
  const stem = p.original
    ? p.original.replace(/\.[^.]+$/, "") + "_edit"
    : part(date.getMonth() + 1) +
      part(date.getDate()) +
      part(date.getFullYear() % 100) +
      (p.kind === "Collage" ? "_collage" : "_new");
  progress("Saving to Pictures…");
  const uri = canvas.toDataURL(
    v.format === "png" ? "image/png" : "image/jpeg",
    v.quality / 100,
  );
  if (!uri.includes(",") || uri.length < 50)
    throw Error("Image too large for this device.");
  Studio.export(uri.split(",")[1], stem, v.format);
}
document.body.className = prefs.theme;
const categories = [
  "All foreground",
  "Airplane",
  "Bicycle",
  "Bird",
  "Boat",
  "Bottle",
  "Bus",
  "Car",
  "Cat",
  "Chair",
  "Cow",
  "Dining table",
  "Dog",
  "Horse",
  "Motorbike",
  "Person",
  "Plant",
  "Sheep",
  "Sofa",
  "Train",
  "TV",
];
function selectObject(o) {
  fields(
    "Select objects",
    [["category", "Class", categories[0], categories]],
    (v) => {
      progress("Finding " + v.category.toLowerCase() + "…");
      Studio.enhance(o.id, "select", String(categories.indexOf(v.category)));
    },
  );
}
function swatches(movie) {
  const grid = el("div", "grid");
  for (const glyph of [
    "●",
    "■",
    "▲",
    "◆",
    "★",
    "❤",
    "✦",
    "→",
    "☀",
    "🌙",
    "🌿",
    "✨",
    "🌸",
    "🦋",
    "🎧",
    "📍",
    "💬",
    "🔥",
  ]) {
    const b = btn(
      glyph,
      () => {
        modal.close();
        change(() => {
          const item = {
            type: "text",
            text: glyph,
            name: glyph,
            color: "#ffffff",
            size: 22,
          };
          if (movie) {
            selected = project.clips.length + project.tracks.length;
            project.tracks.push({
              ...item,
              offset: clock,
              start: 0,
              end: 3000,
              duration: 3600000,
              scale: 1,
              x: 0,
              y: 0,
            });
          } else selected = project.layers.push(layer(item)) - 1;
        });
      },
      "pill",
    );
    b.style.fontSize = "30px";
    grid.append(b);
  }
  grid.style.gridTemplateColumns = "repeat(3,minmax(0,1fr))";
  modal.replaceChildren(
    el("h2", "", "Shapes and stickers"),
    grid,
    btn("Close", () => modal.close()),
  );
  modal.showModal();
}
function brushMask(ctx, strokes, w, h) {
  for (const stroke of strokes) {
    ctx.globalCompositeOperation = stroke.keep
      ? "source-over"
      : "destination-out";
    ctx.strokeStyle = "#fff";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = stroke.width * Math.min(w, h);
    ctx.beginPath();
    for (const [u, v] of stroke.points) ctx.lineTo(u * w, v * h);
    ctx.stroke();
  }
}
async function sourceEditor(o, mode) {
  const img = mode === "Mask" ? null : await image(o, 1024);
  const board = surface(
      ...dimensions(960, img ? img.width / img.height : project.ratio),
    ),
    ctx = board.getContext("2d");
  const { width: w, height: h } = board;
  const source = surface(w, h);
  if (img) source.getContext("2d").drawImage(img, 0, 0, w, h);
  else
    await paint(
      source.getContext("2d"),
      project,
      { ...o, matte: null },
      w,
      h,
      false,
    );
  const strokes = mode === "Mask" ? clone(o.matte || []) : [];
  let rect = o.crop || [0, 0, 1, 1],
    start,
    keep = false;
  const stencil = surface(w, h),
    m = stencil.getContext("2d");
  const point = (e) => {
    const bounds = board.getBoundingClientRect();
    return [
      clamp((e.clientX - bounds.left) / bounds.width, 0, 1),
      clamp((e.clientY - bounds.top) / bounds.height, 0, 1),
    ];
  };
  function update() {
    ctx.fillStyle = "#333";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(source, 0, 0);
    if (mode === "Crop") {
      const [x, y, a, b] = rect;
      ctx.fillStyle = "#14201c99";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(
        img,
        x * img.width,
        y * img.height,
        a * img.width,
        b * img.height,
        x * w,
        y * h,
        a * w,
        b * h,
      );
      ctx.strokeStyle = "white";
      ctx.lineWidth = 3;
      ctx.strokeRect(x * w, y * h, a * w, b * h);
    } else {
      m.globalCompositeOperation = "source-over";
      m.fillStyle = "#fff";
      m.fillRect(0, 0, w, h);
      brushMask(m, strokes, w, h);
      ctx.fillStyle = "#4593bcaa";
      ctx.fillRect(0, 0, w, h);
      m.globalCompositeOperation = "source-in";
      m.drawImage(source, 0, 0);
      ctx.drawImage(stencil, 0, 0);
    }
  }
  board.onpointerdown = (e) => {
    board.setPointerCapture(e.pointerId);
    start = point(e);
    if (mode !== "Crop")
      strokes.push({
        keep,
        width: penSize / 60,
        points: [start, [start[0] + 0.001, start[1]]],
      });
    update();
  };
  board.onpointermove = (e) => {
    if (!start) return;
    const [x, y] = point(e);
    if (mode === "Crop")
      rect = [
        Math.min(x, start[0]),
        Math.min(y, start[1]),
        Math.abs(x - start[0]),
        Math.abs(y - start[1]),
      ];
    else strokes.at(-1).points.push([x, y]);
    update();
  };
  board.onpointerup = board.onpointercancel = () => (start = null);
  const controls = row(
    btn("Reset", () => {
      strokes.length = 0;
      rect = [0, 0, 1, 1];
      update();
    }),
  );
  if (mode !== "Crop") {
    const size = el("input");
    size.type = "range";
    size.min = 1;
    size.max = 25;
    size.value = penSize;
    size.oninput = () => (penSize = +size.value);
    controls.append(
      btn("Undo", () => {
        strokes.pop();
        update();
      }),
      btn("Restore brush", (e) => {
        keep = !keep;
        e.currentTarget.textContent = keep ? "Erase brush" : "Restore brush";
      }),
      size,
    );
  }
  board.style.cssText =
    "display:block;max-height:48dvh;margin:12px auto;max-width:100%;touch-action:none";
  modal.replaceChildren(
    el("h2", "", mode),
    el(
      "p",
      "",
      mode === "Crop"
        ? "Drag across the area to keep."
        : "Brush the area to remove. Blue marks the selection.",
    ),
    board,
    controls,
    row(
      btn("Cancel", () => modal.close()),
      btn(
        "Apply",
        () => {
          if (mode === "Crop" && Math.min(rect[2], rect[3]) < 0.01) return;
          modal.close();
          if (mode === "Remove object") {
            const mask = surface(512, 512).getContext("2d");
            mask.fillStyle = "white";
            mask.fillRect(0, 0, 512, 512);
            brushMask(mask, strokes, 512, 512);
            const pixels = mask.getImageData(0, 0, 512, 512).data;
            let encoded = "";
            for (let i = 3; i < pixels.length; i += 4)
              encoded += String.fromCharCode(255 - pixels[i]);
            if (!encoded.replaceAll("\0", ""))
              return toast("Paint a selection first.");
            progress("Generating the missing area…");
            Studio.enhance(o.id, "inpaint", btoa(encoded));
            return;
          }
          change(() => {
            if (mode === "Crop") {
              o.crop = rect;
              if (project.layers.length === 1)
                project.ratio = (img.width * rect[2]) / (img.height * rect[3]);
            } else o.matte = strokes;
          });
        },
        "solid",
      ),
    ),
  );
  modal.showModal();
  update();
}
function relink(o, item) {
  if (["audio", "video"].includes(o.type)) {
    if (item.duration < o.end)
      return toast("Choose a source that covers the existing trim.");
    o.duration = item.duration;
    o.audio = item.audio;
    o.w = item.w;
    o.h = item.h;
    delete o.peaks;
  } else {
    o.w0 = item.w;
    o.h0 = item.h;
    delete o.mask;
  }
  o.id = item.id;
  o.name = item.name;
  images.clear();
}
function captionFile(tracks) {
  function stamp(ms) {
    const t = Math.round(ms),
      pad = (n) => String(n).padStart(2, "0");
    return (
      [
        Math.floor(t / 3600000),
        Math.floor(t / 60000) % 60,
        Math.floor(t / 1000) % 60,
      ]
        .map(pad)
        .join(":") +
      "," +
      String(t % 1000).padStart(3, "0")
    );
  }
  const text = tracks.filter((t) => t.type === "text" && t.text?.trim());
  const cues = text.some((t) => t.caption)
    ? text.filter((t) => t.caption)
    : text;
  return cues
    .sort((a, b) => a.offset - b.offset)
    .map((c, i) => {
      const start = c.offset || 0;
      return [
        i + 1,
        stamp(start) + " --> " + stamp(start + c.end - (c.start || 0)),
        c.text.trim(),
        "",
      ].join("\r\n");
    })
    .join("\r\n");
}
function parseCaptions(data) {
  const parseTime = (t) =>
    t
      .replace(",", ".")
      .split(":")
      .reduce((acc, v) => acc * 60 + Number(v), 0) * 1000;
  return data
    .trim()
    .replace(/\r/g, "")
    .split(/\n\s*\n/)
    .map((part) => {
      const match = part.match(
        /(\d+:\d\d:\d\d[,.]\d{3})\s*-->\s*(\d+:\d\d:\d\d[,.]\d{3})[^\n]*\n([\s\S]+)/,
      );
      if (!match) throw Error("Invalid SRT cue.");
      const offset = Math.round(parseTime(match[1])),
        end = Math.round(parseTime(match[2])) - offset;
      if (end <= 0) throw Error("Subtitle end must follow its start.");
      const text = match[3].replace(/<[^>]+>/g, "").replace(/\n/g, " ");
      return {
        name: text,
        text,
        type: "text",
        caption: true,
        offset,
        start: 0,
        end,
        duration: 86400000,
        x: 0,
        y: 0.36,
        scale: 1,
        size: 6,
        bold: true,
        color: "#ffffff",
      };
    });
}
function addKey(c) {
  const position = clamp((clock - c.offset) / lengthMs(c), 0, 1);
  fields(
    "Position keyframe",
    [
      ["position", "Time (%)", Math.round(position * 100), { max: 100 }],
      ["x", "X (%)", Math.round(c.x * 100), { min: -100, max: 100 }],
      ["y", "Y (%)", Math.round(c.y * 100), { min: -100, max: 100 }],
    ],
    (v) =>
      change(() => {
        c.keys = (c.keys || []).filter((k) => k.t !== v.position / 100);
        c.keys.push({ t: v.position / 100, x: v.x / 100, y: v.y / 100 });
        c.keys.sort((a, b) => a.t - b.t);
      }),
  );
}
function positionAt(c, time) {
  if (!c.keys?.length) return c;
  const keys = [{ t: 0, x: c.x, y: c.y }, ...c.keys];
  const t = clamp((time - c.offset) / lengthMs(c), 0, 1);
  const a = keys.findLast((k) => k.t <= t),
    b = keys.find((k) => k.t > t);
  if (!b) return a;
  const f = (t - a.t) / (b.t - a.t);
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
}
function hslEditor(o) {
  const hues = [
    "Red",
    "Orange",
    "Yellow",
    "Green",
    "Cyan",
    "Blue",
    "Purple",
    "Magenta",
  ];
  fields("Select hue", [["band", "Color", hues[0], hues]], ({ band }) => {
    const key = [0, 30, 60, 120, 180, 240, 270, 300][hues.indexOf(band)];
    const h = o.hsl?.[key] || {};
    fields(
      band + " HSL",
      [
        ["h", "Hue shift", h.h || 0, { min: -180, max: 180 }],
        ["s", "Saturation", h.s || 0, { min: -100, max: 100 }],
        ["l", "Lightness", h.l || 0, { min: -100, max: 100 }],
      ],
      (v) =>
        change(() => {
          o.hsl ??= {};
          o.hsl[key] = v;
        }),
    );
  });
}
// Upload decoded frames only while a live clip is visible. Native playback
// continues to supply the audio clock and touch controls.
function liveSurface(player, c) {
  const canvas = el("canvas", "live");
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false });
  if (!gl) return;
  canvas.width = Math.min(1440, player.videoWidth);
  canvas.height = Math.max(
    1,
    Math.round((canvas.width * player.videoHeight) / player.videoWidth),
  );
  const program = gl.createProgram();
  function attach(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  attach(
    gl.VERTEX_SHADER,
    `#version 300 es
    out vec2 uv;
    void main(){
        vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
        gl_Position=vec4(p*2.-1.,0.,1.);
        uv=vec2(p.x,1.-p.y);
    }`,
  );
  attach(
    gl.FRAGMENT_SHADER,
    `#version 300 es
    precision highp float;
    uniform sampler2D frame;
    uniform vec4 grade;
    uniform vec3 balance;
    in vec2 uv;
    out vec4 outputColor;
    void main(){
        vec2 d=1./vec2(textureSize(frame,0));
        vec3 rgb=texture(frame,uv).rgb;
        vec3 around=(texture(frame,uv+vec2(d.x,0)).rgb+texture(frame,uv-vec2(d.x,0)).rgb+
           texture(frame,uv+vec2(0,d.y)).rgb+texture(frame,uv-vec2(0,d.y)).rgb)*.25;
        rgb+=balance.z*(rgb-around);
        float luma=dot(rgb,vec3(.299,.587,.114));
        rgb=mix(vec3(luma),rgb,1.+grade.z);
        rgb=(rgb-.5)*(1.+grade.y)+.5+grade.x;
        rgb=rgb*exp2(grade.w)+vec3(balance.x,-balance.y,-balance.x);
        outputColor=vec4(rgb,1.);
    }`,
  );
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.uniform4f(
    gl.getUniformLocation(program, "grade"),
    c.brightness || 0,
    c.contrast || 0,
    c.sat || 0,
    c.exposure || 0,
  );
  gl.uniform3f(
    gl.getUniformLocation(program, "balance"),
    c.warmth || 0,
    c.tint || 0,
    c.sharp || 0,
  );
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.viewport(0, 0, canvas.width, canvas.height);
  canvas.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;filter:blur(" +
    (c.blur || 0) +
    "px)";
  player.onpause = () => (canvas.style.visibility = "hidden");
  player.onplay = () => (canvas.style.visibility = "visible");
  let callback;
  player.releaseLive = () => {
    if (callback) player.cancelVideoFrameCallback(callback);
    player.onplay = null;
    player.onpause = null;
    canvas.remove();
    gl.deleteTexture(texture);
    gl.deleteProgram(program);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    player.releaseLive = null;
  };
  function frame() {
    if (!player.isConnected || player.hidden || gl.isContextLost())
      return player.releaseLive?.();
    if (player.readyState >= 2) {
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        player,
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (!canvas.dataset.rendered && gl.getError() === gl.NO_ERROR)
        canvas.dataset.rendered = "yes";
      if (!canvas.isConnected) player.parentElement.append(canvas);
    }
    callback = player.requestVideoFrameCallback(frame);
  }
  if (player.requestVideoFrameCallback) frame();
}
function liveClip(c, plan = schedule(), part = plan.find((p) => p.c === c)) {
  stopTimeline();
  const player = $("video");
  player.releaseLive?.();
  player.hidden = false;
  player.controls = false;
  player.volume = clamp(c.volume ?? 1, 0, 1);
  player.src = "/preview.mp4?source=" + c.id;
  player.style.filter =
    "brightness(" +
    (1 + (c.brightness || 0)) +
    ") contrast(" +
    (1 + (c.contrast || 0)) +
    ") saturate(" +
    (1 + (c.sat || 0)) +
    ") blur(" +
    (c.blur || 0) +
    "px)";
  player.playbackRate = c.speed || 1;
  player.onloadeddata = () => {
    if (prefs.gpu !== false && !player.hidden) {
      try {
        liveSurface(player, c);
      } catch {
        toast("GPU unavailable. Using video playback.");
      }
    }
  };
  player.onloadedmetadata = () => {
    player.currentTime =
      ((c.start || 0) +
        clamp(clock - part.start, 0, lengthMs(c) - 1) * (c.speed || 1)) /
      1000;
    followPlayer(player, plan, part);
    player.play().catch(() => toast("Press Play"));
  };
  player.onerror = () => {
    stopTimeline();
    player.onerror = null;
    renderMovie(true).catch((e) => {
      progress("");
      toast(e.message);
    });
  };
}
window.addEventListener("resize", () => {
  if (video() && $(".timeline")) timeline();
});
const previous = localStorage.open && Studio.load(localStorage.open);
if (previous) openProject(JSON.parse(previous));
else home();
