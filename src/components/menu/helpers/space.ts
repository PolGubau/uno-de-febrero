import { mat4, quat, vec3 } from "gl-matrix";
import { IcosahedronGeometry } from "./geometries";
import { createProgram, makeBuffer, makeVertexArray } from "./webgl-helpers";

type Body = { position: vec3; radius: number; color: [number, number, number]; style: number; ring?: boolean };
type Mesh = { vao: WebGLVertexArrayObject; count: number };

// Positions form a surrounding sky, rather than competing with the photo globe for depth.
const SPACE_DISTANCE = 1.5;
const distant = (x: number, y: number, z: number) => vec3.fromValues(x * SPACE_DISTANCE, y * SPACE_DISTANCE, z * SPACE_DISTANCE);
export const spaceBodies: Body[] = [
	{ position: distant(-2.6, 1.6, -4), radius: 0.33, color: [0.76, 0.81, 0.84], style: 1 },
	{ position: distant(2.5, 1.65, -4), radius: 0.38, color: [0.92, 0.57, 0.38], style: 0, ring: true },
	{ position: distant(-2.5, 1.8, 4), radius: 0.30, color: [0.82, 0.69, 0.65], style: 1 },
	{ position: distant(2.5, -1.8, 4), radius: 0.38, color: [0.52, 0.72, 0.80], style: 0, ring: true },
	{ position: distant(4.5, 1.7, -1), radius: 0.34, color: [0.89, 0.65, 0.44], style: 0 },
	{ position: distant(-4.5, -1.7, -1), radius: 0.29, color: [0.84, 0.72, 0.55], style: 0 },
	{ position: distant(0, 4.5, 1), radius: 0.35, color: [0.79, 0.64, 0.84], style: 0 },
	{ position: distant(0, -4.5, 1), radius: 0.32, color: [0.87, 0.68, 0.44], style: 0 },
];

const vertexShader = `#version 300 es
uniform mat4 uModel;
uniform mat4 uProjection;
in vec3 aPosition;
in vec3 aNormal;
out vec3 vPosition;
out vec3 vNormal;
void main() {
    vPosition = aPosition;
    vNormal = mat3(uModel) * aNormal;
    gl_Position = uProjection * uModel * vec4(aPosition, 1.);
}`;

const fragmentShader = `#version 300 es
precision highp float;
uniform vec3 uColor;
uniform int uStyle;
uniform float uOpacity;
in vec3 vPosition;
in vec3 vNormal;
out vec4 outColor;
void main() {
    vec3 color = uColor;
    if (uStyle == 0) {
        float bands = sin(vPosition.y * 16. + sin(vPosition.x * 5.) * 1.4);
        color *= .90 + .10 * bands;
    } else if (uStyle == 1) {
        vec3 p = normalize(vPosition);
        float crater = 1.;
        crater -= .22 * (1. - smoothstep(.12, .19, distance(p, normalize(vec3(.35, .45, .8)))));
        crater -= .16 * (1. - smoothstep(.08, .14, distance(p, normalize(vec3(-.45, -.15, .9)))));
        crater -= .14 * (1. - smoothstep(.10, .16, distance(p, normalize(vec3(.05, -.55, .8)))));
        color *= crater;
    } else if (uStyle == 2) {
        if (vPosition.y > .42 || (vPosition.y < -.30 && abs(vPosition.x) > .23)) color = vec3(.91, .35, .31);
        if (vPosition.y < -.53) color = vec3(1., .62, .22);
        if (distance(vPosition.xy, vec2(0., .12)) < .13 && vPosition.z > .1) color = vec3(.27, .65, .79);
    }
    float light = .56 + .44 * max(dot(normalize(vNormal), normalize(vec3(.4, .6, 1.))), 0.);
    outColor = vec4(color * light, uOpacity);
}`;

/** Point and direction along a curved route, in the same coordinate system as the planets. */
export function rocketPosition(from: Body, to: Body, progress: number, bend: number): { position: vec3; direction: vec3 } {
	const line = vec3.normalize(vec3.create(), vec3.sub(vec3.create(), to.position, from.position));
	const start = vec3.scaleAndAdd(vec3.create(), from.position, line, from.radius);
	const end = vec3.scaleAndAdd(vec3.create(), to.position, line, -to.radius);
	const middle = vec3.lerp(vec3.create(), start, end, 0.5);
	middle[1] += bend;
	const t = Math.max(0, Math.min(1, progress));
	const a = vec3.lerp(vec3.create(), start, middle, t);
	const b = vec3.lerp(vec3.create(), middle, end, t);
	return { position: vec3.lerp(vec3.create(), a, b, t), direction: vec3.normalize(vec3.create(), vec3.sub(vec3.create(), b, a)) };
}

function rocketGeometry(): { vertices: Float32Array; normals: Float32Array; indices: Uint16Array } {
	const vertices: number[] = [];
	const normals: number[] = [];
	const triangle = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
		const normal = vec3.normalize(vec3.create(), vec3.cross(vec3.create(), vec3.sub(vec3.create(), b, a), vec3.sub(vec3.create(), c, a)));
		vertices.push(...a, ...b, ...c);
		for (let i = 0; i < 3; i++) normals.push(...normal);
	};
	const sides = 10;
	for (let i = 0; i < sides; i++) {
		const point = (index: number, radius: number, y: number): [number, number, number] => [Math.cos(index * 2 * Math.PI / sides) * radius, y, Math.sin(index * 2 * Math.PI / sides) * radius];
		const a = point(i, .23, -.4), b = point(i + 1, .23, -.4);
		const c = point(i, .23, .42), d = point(i + 1, .23, .42);
		triangle(a, c, b); triangle(b, c, d);
		triangle(c, [0, .82, 0], d);
		triangle(b, [0, -.92, 0], a);
	}
	// Two pairs of fins make the silhouette readable from different angles.
	for (const axis of [0, 2]) for (const sign of [-1, 1]) {
		const p = (width: number, y: number, depth: number): [number, number, number] => axis === 0 ? [sign * width, y, depth] : [depth, y, sign * width];
		const a = p(.18, -.1, -.035), b = p(.46, -.48, 0), c = p(.18, -.48, .035);
		triangle(a, b, c); triangle(c, b, a);
	}
	return { vertices: new Float32Array(vertices), normals: new Float32Array(normals), indices: Uint16Array.from({ length: vertices.length / 3 }, (_, i) => i) };
}

function ringGeometry(): { vertices: Float32Array; normals: Float32Array; indices: Uint16Array } {
	const vertices: number[] = [], normals: number[] = [], indices: number[] = [];
	const segments = 48;
	for (let i = 0; i <= segments; i++) {
		const angle = i * 2 * Math.PI / segments;
		for (const radius of [1.25, 1.75]) {
			vertices.push(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
			normals.push(0, 1, 0);
		}
		if (i < segments) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
	}
	return { vertices: new Float32Array(vertices), normals: new Float32Array(normals), indices: new Uint16Array(indices) };
}

export class SpaceRenderer {
	private program: WebGLProgram | null = null;
	private buffers: WebGLBuffer[] = [];
	private arrays: WebGLVertexArrayObject[] = [];
	private sphere!: Mesh;
	private ring!: Mesh;
	private rocket!: Mesh;
	private locations!: { model: WebGLUniformLocation | null; projection: WebGLUniformLocation | null; color: WebGLUniformLocation | null; style: WebGLUniformLocation | null; opacity: WebGLUniformLocation | null };
	private projection = mat4.create();
	private model = mat4.create();
	private elapsed = 0;

	constructor(private gl: WebGL2RenderingContext) {
		try {
			this.program = createProgram(gl, [vertexShader, fragmentShader], null, { aPosition: 0, aNormal: 1 });
			if (!this.program) throw new Error("Failed to create space program.");
			this.locations = { model: gl.getUniformLocation(this.program, "uModel"), projection: gl.getUniformLocation(this.program, "uProjection"), color: gl.getUniformLocation(this.program, "uColor"), style: gl.getUniformLocation(this.program, "uStyle"), opacity: gl.getUniformLocation(this.program, "uOpacity") };
			const sphere = new IcosahedronGeometry().subdivide(3).spherize();
			this.sphere = this.createMesh({ vertices: sphere.vertexData, normals: sphere.normalData, indices: sphere.indexData });
			this.ring = this.createMesh(ringGeometry());
			this.rocket = this.createMesh(rocketGeometry());
		} catch (error) {
			this.dispose();
			throw error;
		}
	}

	private createMesh(data: { vertices: Float32Array; normals: Float32Array; indices: Uint16Array }): Mesh {
		const gl = this.gl;
		const vertices = makeBuffer(gl, data.vertices, gl.STATIC_DRAW);
		this.buffers.push(vertices);
		const normals = makeBuffer(gl, data.normals, gl.STATIC_DRAW);
		this.buffers.push(normals);
		const geometry = makeVertexArray(gl, [[vertices, 0, 3], [normals, 1, 3]], data.indices);
		if (!geometry) throw new Error("Failed to create space geometry.");
		this.arrays.push(geometry.vertexArray);
		if (!geometry.indexBuffer) throw new Error("Failed to create space index buffer.");
		this.buffers.push(geometry.indexBuffer);
		return { vao: geometry.vertexArray, count: data.indices.length };
	}

	public advance(deltaTime: number): void { this.elapsed += deltaTime; }

	public render(orientation: Readonly<quat>, aspect: number): void {
		const gl = this.gl;
		const fov = aspect >= 1 ? Math.PI / 2 : 2 * Math.atan(1 / Math.max(aspect, 0.01));
		mat4.perspective(this.projection, fov, aspect, .1, 40);
		gl.useProgram(this.program);
		gl.uniformMatrix4fv(this.locations.projection, false, this.projection);
		gl.enable(gl.BLEND);
		gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
		for (const body of spaceBodies) {
			const opacity = this.edgeOpacity(body.position, orientation, body.radius * (body.ring ? 1.75 : 1));
			if (opacity === 0) continue;
			mat4.fromQuat(this.model, orientation as quat);
			mat4.translate(this.model, this.model, body.position);
			mat4.scale(this.model, this.model, [body.radius, body.radius, body.radius]);
			this.draw(this.sphere, body.color, body.style, opacity);
			if (body.ring) {
				mat4.rotateZ(this.model, this.model, .35);
				mat4.rotateX(this.model, this.model, .35);
				gl.disable(gl.CULL_FACE);
				this.draw(this.ring, [0.82, 0.69, 0.58], 3, opacity);
				gl.enable(gl.CULL_FACE);
			}
		}
		for (const [index, from, to, bend] of [[0, 0, 1, 3], [1, 2, 3, .75]] as const) {
			const phase = (this.elapsed / 16000 + index * .38) % 2;
			const progress = phase <= 1 ? phase : 2 - phase;
			const route = rocketPosition(spaceBodies[from], spaceBodies[to], progress, bend * SPACE_DISTANCE);
			const opacity = this.edgeOpacity(route.position, orientation, .23);
			if (opacity === 0) continue;
			if (phase > 1) vec3.negate(route.direction, route.direction);
			const rotation = quat.rotationTo(quat.create(), [0, 1, 0], route.direction);
			mat4.fromQuat(this.model, orientation as quat);
			mat4.translate(this.model, this.model, route.position);
			mat4.multiply(this.model, this.model, mat4.fromQuat(mat4.create(), rotation));
			mat4.scale(this.model, this.model, [.23, .23, .23]);
			this.draw(this.rocket, [.92, .93, .90], 2, opacity);
		}
		gl.bindVertexArray(null);
		gl.disable(gl.BLEND);
	}

	/** Fade out before the bounding sphere reaches any edge of the perspective frustum. */
	private edgeOpacity(position: vec3, orientation: Readonly<quat>, radius: number): number {
		const [x, y, z] = vec3.transformQuat(vec3.create(), position, orientation as quat);
		const horizontal = this.projection[0];
		const vertical = this.projection[5];
		const margin = Math.min(
			(-z - Math.abs(x) * horizontal) / Math.hypot(horizontal, 1) - radius,
			(-z - Math.abs(y) * vertical) / Math.hypot(vertical, 1) - radius,
			-z - .1 - radius,
			40 + z - radius,
		);
		const fade = Math.max(0, Math.min(1, margin / radius));
		return fade * fade * (3 - 2 * fade);
	}

	private draw(mesh: Mesh, color: [number, number, number], style: number, opacity: number): void {
		const gl = this.gl;
		gl.uniformMatrix4fv(this.locations.model, false, this.model);
		gl.uniform3f(this.locations.color, ...color);
		gl.uniform1i(this.locations.style, style);
		gl.uniform1f(this.locations.opacity, opacity);
		gl.bindVertexArray(mesh.vao);
		gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
	}

	public dispose(): void {
		this.buffers.forEach((buffer) => this.gl.deleteBuffer(buffer));
		this.arrays.forEach((array) => this.gl.deleteVertexArray(array));
		this.gl.deleteProgram(this.program);
	}
}
