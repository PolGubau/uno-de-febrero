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
const { DiscGeometry, IcosahedronGeometry } = require("../src/components/menu/helpers/geometries.tsx");
const { rocketPosition, spaceBodies } = require("../src/components/menu/helpers/space.ts");
const InfiniteMenu = require("../src/components/InfiniteMenu.tsx").default;
const App = require("../src/App.tsx").default;
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { mat4, quat, vec3, vec4 } = require("gl-matrix");

test("site metadata and accessible heading use the new name", () => {
  const page = fs.readFileSync("index.html", "utf8");
  const html = renderToStaticMarkup(createElement(InfiniteMenu));
  assert.match(page, /<title>Uno de Febrero<\/title>/);
  assert.match(page, /<meta name="description" content="Uno de Febrero:/);
  assert.match(page, /<meta property="og:title" content="Uno de Febrero"/);
  assert.match(page, /<meta name="twitter:title" content="Uno de Febrero"/);
  assert.match(html, /<h1 class="sr-only">Uno de Febrero<\/h1>/);
});

test("destination text follows separate arcs and starts hidden while settling", () => {
  const html = renderToStaticMarkup(createElement(InfiniteMenu, {
    items: [{ image: "/photo.webp", title: "Barcelona", date: new Date("2022-12-27"), locale: "ca-ES" }],
  }));
  assert.match(html, /class="destination destination--moving"/);
  assert.match(html, /A 350,350 0 0 1/);
  assert.match(html, /A 380,380 0 0 0/);
  const paths = [...html.matchAll(/<textPath[^>]*>(.*?)<\/textPath>/g)];
  assert.equal(paths.length, 2);
  const letters = [...paths[0][1].matchAll(/--letter-step:([0-9.]+)">([^<]*)<\/tspan>/g)];
  assert.equal(letters.map((letter) => letter[2]).join(""), "Barcelona");
  assert.deepEqual(letters.map((letter) => Number(letter[1])), [4, 3, 2, 1, 0, 1, 2, 3, 4]);
  assert.match(paths[1][0], /xml:space="preserve"/);
  assert.match(html, /<h2>Barcelona<\/h2>/);
  assert.doesNotMatch(html, /NASA Earth Observatory/);
  assert.doesNotMatch(html, /planet-scene|planet-surface|planet-orbit/);
});

test("letter animation restarts when movement ends and respects reduced motion", () => {
  const css = fs.readFileSync("src/index.css", "utf8");
  assert.match(css, /\.destination:not\(\.destination--moving\) \.destination-letter\s*\{\s*animation: destination-letter-enter/);
  assert.match(css, /\.destination:not\(\.destination--moving\) text\s*\{\s*animation: destination-text-enter/);
  assert.match(css, /\.destination-date\s*\{[^}]*--letter-delay: 140ms/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.destination:not\(\.destination--moving\) text\s*\{\s*animation: none; transform: none/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.destination:not\(\.destination--moving\) \.destination-letter\s*\{\s*animation: none; fill-opacity: 1; stroke-opacity: 1/);
});

test("space and shooting stars are decorative and respect reduced motion", () => {
  const html = renderToStaticMarkup(createElement(InfiniteMenu));
  const css = fs.readFileSync("src/index.css", "utf8");
  assert.match(html, /class="ambient" aria-hidden="true"/);
  assert.doesNotMatch(html, /class="distant-moon"/);
  assert.match(html, /<canvas class="space-canvas" aria-hidden="true"/);
  assert.equal((html.match(/class="shooting-star shooting-star--/g) || []).length, 2);
  assert.match(css, /\.ambient\s*\{[^}]*pointer-events:\s*none/);
  assert.match(css, /\.ambient\s*\{[^}]*height:\s*100dvh/);
  assert.match(css, /\.space-canvas\s*\{[^}]*width:\s*100%;\s*height:\s*100%/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.shooting-star\s*\{\s*animation:\s*none/);
});

test("the loading screen announces its status and respects reduced motion", () => {
  const html = renderToStaticMarkup(createElement(InfiniteMenu));
  const css = fs.readFileSync("src/index.css", "utf8");
  assert.match(html, /class="loading-screen" role="status"[^>]*>.*Preparando nuestros viajes/);
  assert.match(html, /aria-busy="true"/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.loading-orbit\s*\{\s*animation:\s*none/);
});

test("Earth and cloud textures are bundled WebP files", () => {
  for (const name of ["earth.webp", "earth-clouds.webp"]) {
    const texture = fs.readFileSync(`public/${name}`);
    assert.equal(texture.toString("ascii", 0, 4), "RIFF");
    assert.equal(texture.toString("ascii", 8, 12), "WEBP");
  }
});

test("rocket routes connect the surfaces of their planets and curve between them", () => {
  const [from, to] = spaceBodies;
  const start = rocketPosition(from, to, 0, 4.5);
  const middle = rocketPosition(from, to, .5, 4.5);
  const end = rocketPosition(from, to, 1, 4.5);
  assert.ok(Math.abs(vec3.distance(start.position, from.position) - from.radius) < 1e-5);
  assert.ok(Math.abs(vec3.distance(end.position, to.position) - to.radius) < 1e-5);
  assert.ok(middle.position[1] > (start.position[1] + end.position[1]) / 2);
  assert.ok(middle.position[1] / -middle.position[2] > .7, "the route rises above the central photo");
  assert.ok(Math.abs(vec3.length(middle.direction) - 1) < 1e-5);
  assert.ok(vec3.distance(start.position, end.position) > 1);
  assert.equal(spaceBodies.length, 8, "the background contains fewer planets");
  for (const body of spaceBodies) {
    assert.ok(body.radius / vec3.length(body.position) < .055, "planets appear small and distant");
  }
  for (const body of spaceBodies.slice(0, 2)) {
    assert.ok(body.position[2] < 0);
    assert.ok(Math.abs(body.position[0] / body.position[2]) < .9);
    assert.ok(Math.abs(body.position[1] / body.position[2]) < .9);
  }
});

test("destinations without a capture date do not render an empty date", () => {
  const html = renderToStaticMarkup(createElement(InfiniteMenu, {
    items: [{ image: "/photo.avif", title: "Andorra", locale: "ca-ES" }],
  }));
  assert.match(html, /<h2>Andorra<\/h2>/);
  assert.doesNotMatch(html, /class="destination-date"|<p><\/p>/);
  assert.equal((html.match(/<textPath/g) || []).length, 1);
});

test("dates default to Spanish and fall back to it for unsupported locales", () => {
  for (const locale of [undefined, "zz-ZZ"]) {
    const html = renderToStaticMarkup(createElement(InfiniteMenu, {
      items: [{ image: "/photo.avif", title: "Granada", date: new Date("2026-04-04"), locale }],
    }));
    const date = new Date("2026-04-04").toLocaleDateString("es-ES", {
      year: "numeric", month: "long", day: "numeric", timeZone: "UTC",
    });
    assert.ok(html.includes(`<p lang="es-ES">${date}</p>`));
  }
});

test("photo geometry forms a circular disc with centered texture coordinates", () => {
  const geometry = new DiscGeometry(56, 1);
  assert.deepEqual([...geometry.vertices[0].uv], [0.5, 0.5]);
  assert.equal(geometry.faces.length, 56);
  for (const vertex of geometry.vertices.slice(1)) {
    const [x, y] = vertex.position;
    assert.ok(Math.abs(Math.hypot(x, y) - 1) < 1e-6);
    assert.ok(Math.abs(vertex.uv[0] - (x + 1) / 2) < 1e-6);
    assert.ok(Math.abs(vertex.uv[1] - (y + 1) / 2) < 1e-6);
  }
});

test("the application includes every new AVIF photo and confirmed capture dates", () => {
  const html = renderToStaticMarkup(createElement(App));
  const photos = fs.readdirSync("public/fotos").filter((file) => file.endsWith(".avif")).sort();
  const displayed = [...html.matchAll(/<img src="\/fotos\/([^"]+)"/g)].map((match) => match[1]).sort();
  assert.ok(photos.length > 0);
  assert.deepEqual(displayed, photos);
  const samples = [
    ["Granada", "2026-04-04", "es-ES"], ["Andorra", "2026-04-23", "ca-AD"],
    ["Argentona", "2026-08-12", "ca-ES"], ["Lleida", "2026-02-12", "ca-ES"],
    ["Dénia", "2026-03-30", "ca-ES-valencia"], ["València", "2026-04-06", "ca-ES-valencia"],
    ["A Coruña", "2026-10-23", "gl-ES"], ["Santiago de Compostela", "2026-10-22", "gl-ES"],
    ["Londres", "2026-05-09", "en-GB"], ["Oviedo", "2026-10-18", "ast-ES"],
    ["Vielha", "2026-08-23", "oc-ES"],
  ];
  const items = App().props.items;
  for (const [title, date, locale] of samples) {
    const item = items.find((entry) => entry.title === title);
    assert.equal(item.locale ?? "es-ES", locale, title);
    const resolvedLocale = Intl.DateTimeFormat.supportedLocalesOf(locale)[0] ?? "es-ES";
    const formatted = new Date(date).toLocaleDateString(resolvedLocale, {
      year: "numeric", month: "long", day: "numeric", timeZone: "UTC",
    });
    assert.ok(html.includes(`<h3>${title}</h3><p lang="${resolvedLocale}">${formatted}</p>`), title);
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
  getBoundingClientRect() {
    return { left: this.left, top: this.top, width: this.clientWidth, height: this.clientHeight,
      right: this.left + this.clientWidth, bottom: this.top + this.clientHeight };
  }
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
  const motionQuery = {
    matches: true,
    addEventListener: (_type, callback) => { motionQuery.onChange = callback; },
    removeEventListener: () => { motionQuery.onChange = null; },
  };
  global.window = { devicePixelRatio: 2, matchMedia: () => motionQuery };
  const documentListeners = new Map();
  const drawnImages = [];
  const clearedCells = [];
  global.document = {
    hidden: false,
    addEventListener: (type, callback) => documentListeners.set(type, callback),
    removeEventListener: (type) => documentListeners.delete(type),
    createElement: () => ({ getContext: () => ({ fillRect() {}, clearRect: (...args) => clearedCells.push(args), drawImage: (...args) => drawnImages.push(args) }) }),
  };
  let missingImage;
  let earthImage;
  let cloudImage;
  global.Image = class {
    width = 800;
    height = 400;
    set src(value) {
      if (value === "/earth.webp") earthImage = this;
      if (value === "/earth-clouds.webp") cloudImage = this;
      if (value === "missing") missingImage = this;
      else {
        if (value === "portrait") { this.width = 400; this.height = 800; }
        queueMicrotask(() => this.onload());
      }
    }
  };
  const deleted = [];
  const uploads = [];
  const draws = [];
  let captureModels = false;
  let captureViewports = false;
  const models = [];
  const viewports = [];
  let currentModel, currentProjection, currentStyle, currentOpacity;
  const canvas = new FakeCanvas();
  canvas.clientWidth = 1000;
  canvas.clientHeight = 700;
  const area = new FakeCanvas(300, 100);
  const gl = new Proxy({ get drawingBufferWidth() { return canvas.width; }, get drawingBufferHeight() { return canvas.height; } }, {
    get(target, key) {
      if (key in target) return target[key];
      if (typeof key === "string" && key === key.toUpperCase()) return 1;
      if (key === "getShaderParameter" || key === "getProgramParameter") return () => true;
      if (key === "getAttribLocation") return () => 0;
      if (key === "getUniformLocation") return (_program, name) => ({ name });
      if (String(key).startsWith("create")) return () => ({});
      if (key === "uniformMatrix4fv") return (location, _transpose, matrix) => {
        if (!captureModels) return;
        if (location?.name === "uModel") currentModel = [...matrix];
        if (location?.name === "uProjection") currentProjection = [...matrix];
      };
      if (key === "uniform1i") return (location, value) => { if (captureModels && location?.name === "uStyle") currentStyle = value; };
      if (key === "uniform1f") return (location, value) => { if (captureModels && location?.name === "uOpacity") currentOpacity = value; };
      if (key === "viewport") return (...args) => { if (captureViewports) viewports.push(args); };
      if (key === "texImage2D" || key === "texSubImage2D") return (...args) => uploads.push([key, args]);
      if (key === "drawElements" || key === "drawElementsInstanced") return (...args) => {
        draws.push([key, args]);
        if (captureModels && key === "drawElements") models.push({ model: currentModel, projection: currentProjection, style: currentStyle, opacity: currentOpacity });
      };
      if (String(key).startsWith("delete")) return (resource) => deleted.push([key, resource]);
      return () => {};
    },
  });
  canvas.gl = gl;
  gl.canvas = canvas;
  const items = ["ok", "portrait", "missing"].map((image) => ({ image, title: image, date: new Date(), locale: "ca" }));
  const movements = [];
  let ready = 0;
  const gallery = new InfiniteGridMenu(canvas, items, () => {}, (moving) => movements.push(moving), (instance) => instance.run(), area, () => ready++);
  assert.ok(gallery.discGeo instanceof DiscGeometry, "the gallery renders photos as discs");
  assert.equal(canvas.contextOptions.alpha, true);
  assert.equal(canvas.contextOptions.premultipliedAlpha, false);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(drawnImages.length, 2);
  assert.deepEqual(drawnImages[0].slice(1), [200, 0, 400, 400, 0, 0, 512, 512], "landscape photos fill the circle with a centered crop");
  assert.deepEqual(drawnImages[1].slice(1), [0, 200, 400, 400, 0, 0, 512, 512], "portrait photos fill the circle with a centered crop");
  assert.deepEqual(clearedCells, [[0, 0, 512, 512], [0, 0, 512, 512]]);
  assert.equal(uploads.length, 7);
  assert.deepEqual(uploads.map(([method]) => method), ["texImage2D", "texImage2D", "texImage2D", "texSubImage2D", "texSubImage2D", "texImage2D", "texImage2D"]);
  assert.equal(uploads.at(-2)[1].at(-1), earthImage, "the Earth image reaches its texture");
  assert.equal(uploads.at(-1)[1].at(-1), cloudImage, "the cloud image reaches its texture");
  assert.equal(ready, 0, "the loader waits for every photo");
  missingImage.onerror();
  missingImage.onerror();
  assert.equal(ready, 0, "the loader remains until the completed scene is rendered");
  assert.equal(uploads.length, 7, "a failed photo keeps its placeholder");
  for (let i = 0; frames.size && i < 2000; i++) {
    const [id, callback] = frames.entries().next().value;
    frames.delete(id);
    callback(time += 16);
  }
  assert.equal(frames.size, 0, "animation should stop after settling");
  assert.equal(ready, 1, "the loader completes once after failed and loaded assets settle");
  assert.deepEqual(movements, [false], "the label appears only after the photo settles");
  earthImage.onload();
  assert.equal(frames.size, 1, "a late Earth texture wakes the settled renderer");
  const [earthFrameId, earthFrame] = frames.entries().next().value;
  frames.delete(earthFrameId);
  earthFrame(time += 16);
  assert.equal(frames.size, 0);
  const restingOrientation = [...gallery.control.orientation];
  assert.deepEqual(draws.slice(-3).map(([method]) => method), ["drawElements", "drawElements", "drawElementsInstanced"], "Earth and clouds are rendered before the photos");
  assert.equal(draws.at(-3)[1][1], 20 * 4 ** 4 * 3, "the Earth is a subdivided sphere");
  captureViewports = true;
  gallery.render();
  captureViewports = false;
  assert.deepEqual(viewports, [[0, 0, 2000, 1400], [600, 400, 800, 800]], "space fills the viewport while Earth stays aligned with its interaction area");
  assert.ok(Math.abs(gallery.space.projection[0] - .7) < 1e-6, "space uses the viewport aspect ratio");
  assert.equal(gallery.camera.aspect, 1, "Earth keeps the interaction area's aspect ratio");
  canvas.clientWidth = 600;
  canvas.clientHeight = 900;
  area.left = 120;
  area.top = 225;
  area.clientWidth = 360;
  area.clientHeight = 450;
  gallery.resize();
  captureViewports = true;
  gallery.render();
  captureViewports = false;
  assert.deepEqual(viewports.slice(-2), [[0, 0, 1200, 1800], [240, 450, 720, 900]], "resizing updates both viewports at device pixel ratio 2");
  assert.ok(Math.abs(gallery.camera.aspect - .8) < 1e-6);
  assert.ok(Math.abs(gallery.space.projection[5] - 2 / 3) < 1e-6);
  canvas.clientWidth = 1000;
  canvas.clientHeight = 700;
  area.left = 300;
  area.top = 100;
  area.clientWidth = 400;
  area.clientHeight = 400;
  gallery.resize();
  const [resizeFrameId, resizeFrame] = frames.entries().next().value;
  frames.delete(resizeFrameId);
  resizeFrame(time += 16);
  captureModels = true;
  gallery.space.render(quat.create(), 1000 / 700);
  const backgroundMoon = models.splice(0)[0];
  const moonCenter = vec4.transformMat4(vec4.create(), [0, 0, 0, 1], backgroundMoon.model);
  const moonClip = vec4.transformMat4(vec4.create(), moonCenter, backgroundMoon.projection);
  assert.ok((moonClip[0] / moonClip[3] + 1) * canvas.clientWidth / 2 < area.left, "planets can appear outside the photo area");
  gallery.space.render(quat.create(), 1);
  const initialModels = models.splice(0);
  const rotation = quat.setAxisAngle(quat.create(), [0, 0, 1], .1);
  gallery.space.render(rotation, 1);
  const rotatedModels = models.splice(0);
  const expectedPosition = vec3.transformQuat(vec3.create(), spaceBodies[0].position, rotation);
  assert.ok(vec3.distance(rotatedModels[0].model.slice(12, 15), expectedPosition) < 1e-5, "planets share the drag rotation");
  const initialRocket = initialModels.find(({ style }) => style === 2);
  const rotatedRocket = rotatedModels.find(({ style }) => style === 2);
  assert.ok(initialRocket && rotatedRocket);
  assert.notDeepEqual(rotatedRocket.model, initialRocket.model, "rockets share the drag rotation");
  gallery.space.advance(4000);
  gallery.space.render(quat.create(), 1);
  assert.notDeepEqual(models.find(({ style }) => style === 2).model.slice(12, 15), initialRocket.model.slice(12, 15), "rockets move along their routes");
  models.length = 0;
  const sphereVertices = new IcosahedronGeometry().subdivide(3).spherize().vertices.map(({ position }) => position);
  const ringVertices = Array.from({ length: 48 }, (_, i) => [1.75 * Math.cos(i * Math.PI / 24), 0, 1.75 * Math.sin(i * Math.PI / 24)]);
  let faded = false;
  let rendered = 0;
  for (const aspect of [.65, 1, 1.7]) {
    for (let step = 0; step < 24; step++) {
      const orientation = quat.fromEuler(quat.create(), step * 17, step * 31, step * 11);
      gallery.space.render(orientation, aspect);
      for (const { model, projection, style, opacity } of models.splice(0)) {
        assert.ok(opacity > 0 && opacity <= 1);
        if (opacity < .999) faded = true;
        if (style === 2) continue;
        rendered++;
        for (const position of style === 3 ? ringVertices : sphereVertices) {
          const world = vec4.transformMat4(vec4.create(), [...position, 1], model);
          const clip = vec4.transformMat4(vec4.create(), world, projection);
          assert.ok(clip[3] > 0 && Math.abs(clip[0]) <= clip[3] + 1e-5 && Math.abs(clip[1]) <= clip[3] + 1e-5,
            `planet or ring clipped at aspect ${aspect}, rotation ${step}`);
        }
      }
    }
  }
  assert.ok(rendered > 0, "planets remain visible");
  assert.ok(faded, "objects fade before reaching a viewport edge");
  captureModels = false;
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
  assert.ok(photoRadius > 0.33 && photoRadius < 0.35, "the enlarged photo should fit close to the text arcs");
  for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const corner = vec4.transformMat4(vec4.create(), [x, y, 0, 1], matrix);
    vec3.scale(corner, vec3.normalize(corner, corner), radius);
    const [clipX, clipY] = project(corner);
    assert.ok(Math.abs(clipX) < 1 && Math.abs(clipY) < 1, "the selected photo fits entirely inside the canvas");
  }
  const originalUpdate = gallery.control.update;
  gallery.control.update = () => {};
  const separated = (first, second) => {
    for (const polygon of [first, second]) {
      for (let i = 0; i < polygon.length; i++) {
        const [x, y] = polygon[i];
        const [nextX, nextY] = polygon[(i + 1) % polygon.length];
        const axis = [y - nextY, nextX - x];
        const projectOnAxis = ([px, py]) => px * axis[0] + py * axis[1];
        const a = first.map(projectOnAxis);
        const b = second.map(projectOnAxis);
        if (Math.max(...a) < Math.min(...b) || Math.max(...b) < Math.min(...a)) return true;
      }
    }
    return false;
  };
  for (const [width, height] of [[400, 400], [390, 500], [1000, 700]]) {
    area.clientWidth = width;
    area.clientHeight = height;
    gallery.updateProjectionMatrix();
    for (let selected = 0; selected < gallery.instancePositions.length; selected++) {
      const direction = vec3.normalize(vec3.create(), gallery.instancePositions[selected]);
      for (const roll of [0, Math.PI / 12, Math.PI / 6, Math.PI / 4]) {
        const align = quat.rotationTo(quat.create(), direction, [0, 0, -1]);
        const rotation = quat.setAxisAngle(quat.create(), [0, 0, 1], roll);
        quat.multiply(gallery.control.orientation, rotation, align);
        gallery.animate(16);
        const visible = gallery.discInstances.matrices.flatMap((photo, index) => {
          const photoCenter = vec4.transformMat4(vec4.create(), [0, 0, 0, 1], photo);
          const facing = vec3.dot([photo[8], photo[9], photo[10]], [
            -photoCenter[0], -photoCenter[1], gallery.camera.position[2] - photoCenter[2],
          ]) > 0;
          const radius = vec3.length(photoCenter);
          const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => {
            const corner = vec4.transformMat4(vec4.create(), [x, y, 0, 1], photo);
            vec3.scale(corner, vec3.normalize(corner, corner), radius);
            return project(corner);
          });
          if (!facing || !corners.every(([x, y]) => Math.abs(x) <= 1 && Math.abs(y) <= 1)) return [];
          const outline = gallery.discGeo.vertices.slice(1).map(({ position }) => {
            const edge = vec4.transformMat4(vec4.create(), [...position, 1], photo);
            vec3.scale(edge, vec3.normalize(edge, edge), radius);
            return project(edge);
          });
          return [{ index, outline }];
        });
        const active = visible.find((photo) => photo.index === selected);
        assert.ok(active, `selected photo should fit at ${width}x${height}`);
        assert.ok(visible.length >= 3, `neighboring photos should fit at ${width}x${height}, vertex ${selected}, roll ${roll}: ${visible.length}`);
        for (const photo of visible.filter((photo) => photo !== active)) {
          assert.ok(separated(photo.outline, active.outline),
            `neighbor ${photo.index} should not cover the selected photo at ${width}x${height}, vertex ${selected}, roll ${roll}`);
        }
      }
    }
  }
  for (const [cameraZ, expectedRadius] of [[3, 0.82], [3.4, 0.68], [3.8, 0.54]]) {
    gallery.camera.position[2] = cameraZ;
    gallery.animate(16);
    for (let i = 0; i < gallery.instancePositions.length; i++) {
      const photo = gallery.discInstances.matrices[i];
      const center = vec3.fromValues(photo[12], photo[13], photo[14]);
      const direction = vec3.transformQuat(vec3.create(), gallery.instancePositions[i], gallery.control.orientation);
      vec3.normalize(direction, direction);
      vec3.negate(direction, direction);
      assert.ok(Math.abs(vec3.length(center) - expectedRadius) < 1e-5, "photos share an expanding spherical surface");
      assert.ok(vec3.distance(vec3.normalize(center, center), direction) < 1e-5, "photos keep their globe positions throughout the transition");
    }
  }
  gallery.camera.position[2] = 3;
  gallery.control.update = originalUpdate;
  quat.copy(gallery.control.orientation, restingOrientation);
  area.clientWidth = 400;
  area.clientHeight = 400;
  gallery.updateProjectionMatrix();
  const restingFov = gallery.camera.fov;
  const selectedIndex = gallery.findNearestVertexIndex();
  const initialDirection = vec3.transformQuat(vec3.create(), gallery.instancePositions[selectedIndex], gallery.control.orientation);
  area.dispatch("pointerdown", { pointerId: 2, clientX: area.left + 100, clientY: area.top + 100 });
  assert.equal(frames.size, 1, "interaction should wake the renderer");
  assert.equal(movements.at(-1), true, "the label hides as soon as dragging starts");
  area.dispatch("pointermove", { pointerId: 2, clientX: area.left + 220, clientY: area.top + 160 });
  let [id, callback] = frames.entries().next().value;
  frames.delete(id);
  callback(time += 16);
  assert.notDeepEqual([...gallery.control.orientation], restingOrientation, "dragging rotates the gallery");
  const draggedDirection = vec3.transformQuat(vec3.create(), gallery.instancePositions[selectedIndex], gallery.control.orientation);
  assert.ok(-draggedDirection[0] > -initialDirection[0], "the front of the globe follows a rightward drag");
  const earthModel = mat4.fromQuat(mat4.create(), gallery.control.orientation);
  mat4.scale(earthModel, earthModel, [0.5, 0.5, 0.5]);
  assert.deepEqual([...gallery.earth.model], [...earthModel], "the Earth uses the same rotation as the gallery");
  gallery.resize();
  assert.equal(gallery.camera.fov, restingFov, "resizing during a drag keeps the resting projection");
  for (let i = 0; i < 150; i++) {
    [id, callback] = frames.entries().next().value;
    frames.delete(id);
    callback(time += 16);
  }
  for (let i = 0; i < gallery.instancePositions.length; i++) {
    const photo = gallery.discInstances.matrices[i];
    const center = vec3.fromValues(photo[12], photo[13], photo[14]);
    const rotated = vec3.transformQuat(vec3.create(), gallery.instancePositions[i], gallery.control.orientation);
    vec3.normalize(rotated, rotated);
    vec3.negate(rotated, rotated);
    assert.ok(Math.abs(vec3.length(center) - 0.54) < 1e-4, "photos sit just above the Earth and clouds");
    assert.ok(vec3.distance(vec3.normalize(center, center), rotated) < 1e-4, "photos rotate with the Earth's surface");
    assert.ok(Math.abs(Math.hypot(photo[0], photo[1], photo[2]) - 0.10) < 1e-4, "dragging keeps photos uniformly sized");
  }
  area.dispatch("pointerup", { pointerId: 2 });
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
  motionQuery.matches = false;
  motionQuery.onChange();
  const startingAngle = gallery.earth.cloudAngle;
  const startingFlight = gallery.space.elapsed;
  [id, callback] = frames.entries().next().value;
  frames.delete(id);
  callback(time += 16);
  assert.ok(gallery.earth.cloudAngle > startingAngle, "clouds rotate independently when the gallery is settled");
  assert.ok(gallery.space.elapsed > startingFlight, "rockets travel independently when the gallery is settled");
  assert.equal(frames.size, 1, "clouds continue animating after the gallery settles");
  assert.equal(movements.at(-1), false, "cloud animation does not hide the destination label");
  const cloudModel = mat4.fromQuat(mat4.create(), gallery.control.orientation);
  mat4.rotateY(cloudModel, cloudModel, gallery.earth.cloudAngle);
  mat4.scale(cloudModel, cloudModel, [0.505, 0.505, 0.505]);
  assert.deepEqual([...gallery.earth.cloudModel], [...cloudModel], "clouds follow the globe with their own rotation");
  gallery.earth.cloudsLoaded = false;
  const flightWithoutClouds = gallery.space.elapsed;
  [id, callback] = frames.entries().next().value;
  frames.delete(id);
  callback(time += 16);
  assert.ok(gallery.space.elapsed > flightWithoutClouds && frames.size === 1, "rockets animate even if cloud imagery fails to load");
  gallery.earth.cloudsLoaded = true;
  document.hidden = true;
  documentListeners.get("visibilitychange")();
  assert.equal(frames.size, 0, "cloud animation pauses in a hidden tab");
  document.hidden = false;
  documentListeners.get("visibilitychange")();
  motionQuery.matches = true;
  motionQuery.onChange();
  const pausedAngle = gallery.earth.cloudAngle;
  const pausedFlight = gallery.space.elapsed;
  [id, callback] = frames.entries().next().value;
  frames.delete(id);
  callback(time += 16);
  assert.equal(gallery.earth.cloudAngle, pausedAngle, "reduced motion freezes the clouds");
  assert.equal(gallery.space.elapsed, pausedFlight, "reduced motion freezes the rockets");
  assert.equal(frames.size, 0, "reduced motion stops the idle animation");
  gallery.dispose();
  assert.equal(frames.size, 0);
  assert.equal(canvas.listeners.size, 0);
  assert.equal(area.listeners.size, 0);
  assert.equal(documentListeners.size, 0);
  assert.equal(motionQuery.onChange, null);
  assert.equal(deleted.filter(([method, resource]) => method === "deleteBuffer" && resource).length, 15);
  assert.equal(deleted.filter(([method, resource]) => method === "deleteVertexArray" && resource).length, 5);
  assert.equal(deleted.filter(([method, resource]) => method === "deleteTexture" && resource).length, 3);
  earthImage.onload();
  cloudImage.onload();
  assert.equal(uploads.length, 8, "images finishing after disposal are not uploaded");

  const pendingImages = new Map();
  global.Image = class { set src(value) { pendingImages.set(value, this); } };
  let fallbackReady = 0;
  const fallbackGallery = new InfiniteGridMenu(canvas, [items[0]], () => {}, () => {}, undefined, area, () => fallbackReady++);
  pendingImages.get("ok").onerror();
  pendingImages.get("/earth.webp").onerror();
  assert.equal(fallbackReady, 0, "the loader still waits for clouds");
  pendingImages.get("/earth-clouds.webp").onerror();
  assert.equal(fallbackGallery.earth.cloudsLoaded, false, "failed clouds do not start cloud animation");
  const [fallbackFrameId, fallbackFrame] = frames.entries().next().value;
  frames.delete(fallbackFrameId);
  fallbackFrame(time += 16);
  assert.equal(fallbackReady, 1, "texture errors do not trap the loader");
  fallbackGallery.dispose();

  let disposedReady = 0;
  const disposedGallery = new InfiniteGridMenu(canvas, [items[0]], () => {}, () => {}, undefined, area, () => disposedReady++);
  disposedGallery.dispose();
  for (const image of pendingImages.values()) image.onerror();
  assert.equal(disposedReady, 0, "late image failures do not notify a disposed gallery");
  assert.equal(frames.size, 0);
});
