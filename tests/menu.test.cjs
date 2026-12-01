const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

// Run the existing TypeScript sources without adding a test dependency.
for (const extension of [".ts", ".tsx"]) {
  require.extensions[extension] = (module, filename) => {
    const source = fs.readFileSync(filename, "utf8");
    const compiled = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
    });
    module._compile(compiled.outputText, filename);
  };
}
require.extensions[".css"] = () => {};

const { ArcballControl } = require("../src/components/menu/helpers/controls.tsx");
const { InfiniteGridMenu } = require("../src/components/menu/helpers/grid.tsx");
const InfiniteMenu = require("../src/components/InfiniteMenu.tsx").default;
const App = require("../src/App.tsx").default;
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { vec3, vec4 } = require("gl-matrix");

test("destination text follows separate arcs and starts hidden while settling", () => {
  const html = renderToStaticMarkup(createElement(InfiniteMenu, {
    items: [{ image: "/photo.webp", title: "Barcelona", date: new Date("2022-12-27"), locale: "ca-ES" }],
  }));
  assert.match(html, /class="destination destination--moving"/);
  assert.match(html, /A 375,375 0 0 1/);
  assert.match(html, /A 390,390 0 0 0/);
  assert.match(html, /<textPath[^>]*>Barcelona<\/textPath>/);
  assert.equal((html.match(/<textPath/g) || []).length, 2);
  assert.match(html, /class="planet-scene" aria-hidden="true"/);
});

test("destinations without a capture date do not render an empty date", () => {
  const html = renderToStaticMarkup(createElement(InfiniteMenu, {
    items: [{ image: "/photo.avif", title: "Andorra", locale: "ca-ES" }],
  }));
  assert.match(html, /<h1>Andorra<\/h1>/);
  assert.doesNotMatch(html, /class="destination-date"|<p><\/p>/);
  assert.equal((html.match(/<textPath/g) || []).length, 1);
});

test("the application includes every new AVIF photo and confirmed capture dates", () => {
  const html = renderToStaticMarkup(createElement(App));
  const photos = fs.readdirSync("public/fotos").filter((file) => file.endsWith(".avif")).sort();
  const displayed = [...html.matchAll(/<img src="\/fotos\/([^"]+)"/g)].map((match) => match[1]).sort();
  assert.ok(photos.length > 0);
  assert.deepEqual(displayed, photos);
  for (const [title, date] of [["Argentona", "2026-08-12"], ["Dénia", "2026-03-30"], ["Lleida", "2026-02-12"], ["València", "2026-04-06"]]) {
    const formatted = new Date(date).toLocaleDateString("ca-ES", {
      year: "numeric", month: "long", day: "numeric", timeZone: "UTC",
    });
    assert.ok(html.includes(`<h3>${title}</h3><p>${formatted}</p>`), title);
  }
});

class FakeCanvas {
  constructor(left = 0, top = 0) {
    this.left = left;
    this.top = top;
    this.clientWidth = 400;
    this.clientHeight = 400;
    this.style = {};
    this.listeners = new Map();
  }
  addEventListener(type, handler) { this.listeners.set(type, handler); }
  removeEventListener(type) { this.listeners.delete(type); }
  getBoundingClientRect() { return { left: this.left, top: this.top }; }
  setPointerCapture(pointerId) { this.capturedPointer = pointerId; }
  dispatch(type, event) { this.listeners.get(type)?.(event); }
  getContext(type, options) { this.contextOptions = options; return this.gl; }
}

test("dragging uses canvas-relative coordinates and releases cancelled pointers", () => {
  const first = new FakeCanvas();
  const offset = new FakeCanvas(120, 200);
  let interactions = 0;
  const a = new ArcballControl(first);
  const b = new ArcballControl(offset, undefined, () => interactions++);
  for (const canvas of [first, offset]) {
    canvas.dispatch("pointerdown", { pointerId: 1, clientX: canvas.left + 80, clientY: canvas.top + 90 });
    canvas.dispatch("pointermove", { pointerId: 1, clientX: canvas.left + 180, clientY: canvas.top + 140 });
  }
  a.update(16);
  b.update(16);
  assert.deepEqual([...a.orientation], [...b.orientation]);
  assert.equal(offset.capturedPointer, 1);
  offset.dispatch("pointercancel", { pointerId: 1 });
  assert.equal(b.isPointerDown, false);
  assert.equal(interactions, 3);
  a.dispose();
  b.dispose();
  assert.equal(offset.listeners.size, 0);
});

test("the gallery settles, wakes, handles image failures and releases resources", async (t) => {
  const originals = { document: global.document, window: global.window, Image: global.Image,
    requestAnimationFrame: global.requestAnimationFrame, cancelAnimationFrame: global.cancelAnimationFrame };
  t.after(() => Object.assign(global, originals));
  const frames = new Map();
  let nextFrame = 0;
  let time = 0;
  global.requestAnimationFrame = (callback) => { frames.set(++nextFrame, callback); return nextFrame; };
  global.cancelAnimationFrame = (id) => frames.delete(id);
  global.window = { devicePixelRatio: 1 };
  const documentListeners = new Map();
  const drawnImages = [];
  global.document = {
    hidden: false,
    addEventListener: (type, callback) => documentListeners.set(type, callback),
    removeEventListener: (type) => documentListeners.delete(type),
    createElement: () => ({ getContext: () => ({ fillRect() {}, drawImage: (...args) => drawnImages.push(args) }) }),
  };
  let missingImage;
  global.Image = class {
    width = 800;
    height = 400;
    set src(value) {
      if (value === "missing") missingImage = this;
      else queueMicrotask(() => this.onload());
    }
  };
  const deleted = [];
  const uploads = [];
  const gl = new Proxy({ drawingBufferWidth: 400, drawingBufferHeight: 400 }, {
    get(target, key) {
      if (key in target) return target[key];
      if (typeof key === "string" && key === key.toUpperCase()) return 1;
      if (key === "getShaderParameter" || key === "getProgramParameter") return () => true;
      if (key === "getAttribLocation") return () => 0;
      if (key === "getUniformLocation" || String(key).startsWith("create")) return () => ({});
      if (key === "texImage2D" || key === "texSubImage2D") return (...args) => uploads.push([key, args]);
      if (String(key).startsWith("delete")) return (resource) => deleted.push([key, resource]);
      return () => {};
    },
  });
  const canvas = new FakeCanvas();
  canvas.gl = gl;
  gl.canvas = canvas;
  const items = ["ok", "missing"].map((image) => ({ image, title: image, date: new Date(), locale: "ca" }));
  const movements = [];
  const orientations = [];
  const gallery = new InfiniteGridMenu(canvas, items, () => {}, (moving) => movements.push(moving), (instance) => instance.run(), (orientation) => orientations.push([...orientation]));
  assert.equal(canvas.contextOptions.alpha, true);
  assert.equal(canvas.contextOptions.premultipliedAlpha, false);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(drawnImages.length, 1);
  assert.deepEqual(drawnImages[0].slice(1, 5), [200, 0, 400, 400]);
  assert.equal(uploads.length, 2);
  assert.deepEqual(uploads.map(([method]) => method), ["texImage2D", "texSubImage2D"]);
  missingImage.onerror();
  assert.equal(uploads.length, 2, "a failed photo keeps its placeholder");
  for (let i = 0; frames.size && i < 2000; i++) {
    const [id, callback] = frames.entries().next().value;
    frames.delete(id);
    callback(time += 16);
  }
  assert.equal(frames.size, 0, "animation should stop after settling");
  assert.deepEqual(movements, [false], "the label appears only after the photo settles");
  const restingOrientation = orientations.at(-1);
  const matrix = gallery.discInstances.matrices[gallery.findNearestVertexIndex()];
  const center = vec4.transformMat4(vec4.create(), [0, 0, 0, 1], matrix);
  const edge = vec4.transformMat4(vec4.create(), [1, 0, 0, 1], matrix);
  const radius = vec3.length(center);
  vec3.scale(edge, vec3.normalize(edge, edge), radius);
  const project = (position) => {
    const view = vec4.transformMat4(vec4.create(), position, gallery.camera.matrices.view);
    const clip = vec4.transformMat4(vec4.create(), view, gallery.camera.matrices.projection);
    return [clip[0] / clip[3], clip[1] / clip[3]];
  };
  const projectedCenter = project(center);
  const projectedEdge = project(edge);
  const photoRadius = Math.hypot(projectedEdge[0] - projectedCenter[0], projectedEdge[1] - projectedCenter[1]) / 2;
  assert.ok(photoRadius > 0.23 && photoRadius < 0.26, "the active photo should leave the surrounding planet visible");
  const restingFov = gallery.camera.fov;
  canvas.dispatch("pointerdown", { pointerId: 2, clientX: 100, clientY: 100 });
  assert.equal(frames.size, 1, "interaction should wake the renderer");
  assert.equal(movements.at(-1), true, "the label hides as soon as dragging starts");
  canvas.dispatch("pointermove", { pointerId: 2, clientX: 220, clientY: 160 });
  let [id, callback] = frames.entries().next().value;
  frames.delete(id);
  callback(time += 16);
  assert.notDeepEqual(orientations.at(-1), restingOrientation, "the planet follows the gallery rotation during a drag");
  gallery.resize();
  assert.equal(gallery.camera.fov, restingFov, "resizing during a drag keeps the resting projection");
  canvas.dispatch("pointerup", { pointerId: 2 });
  for (let i = 0; frames.size && i < 2000; i++) {
    [id, callback] = frames.entries().next().value;
    frames.delete(id);
    callback(time += 16);
  }
  assert.equal(frames.size, 0, "animation should settle again after a drag");
  assert.equal(movements.at(-1), false, "the label reappears after settling");
  gallery.resize();
  document.hidden = true;
  documentListeners.get("visibilitychange")();
  assert.equal(frames.size, 0);
  document.hidden = false;
  documentListeners.get("visibilitychange")();
  assert.equal(frames.size, 1);
  gallery.dispose();
  assert.equal(frames.size, 0);
  assert.equal(canvas.listeners.size, 0);
  assert.equal(documentListeners.size, 0);
  assert.equal(deleted.filter(([method, resource]) => method === "deleteBuffer" && resource).length, 4);
  assert.ok(deleted.some(([method, resource]) => method === "deleteTexture" && resource));
});
