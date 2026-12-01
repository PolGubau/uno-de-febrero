import { mat4, type quat } from "gl-matrix";
import { IcosahedronGeometry } from "./geometries";
import { createAndSetupTexture, createProgram, makeBuffer, makeVertexArray } from "./webgl-helpers";

const vertexShader = `#version 300 es
uniform mat4 uModel;
uniform mat4 uView;
uniform mat4 uProjection;
in vec3 aPosition;
out vec3 vPosition;
out vec3 vNormal;
void main() {
    vPosition = aPosition;
    vNormal = mat3(uModel) * aPosition;
    gl_Position = uProjection * uView * uModel * vec4(aPosition, 1.);
}`;

const fragmentShader = `#version 300 es
precision highp float;
uniform sampler2D uTexture;
in vec3 vPosition;
in vec3 vNormal;
out vec4 outColor;
const float PI = 3.14159265359;
void main() {
    vec3 position = normalize(vPosition);
    vec2 uv = vec2(atan(position.x, position.z) / (2. * PI) + .5,
                   acos(clamp(position.y, -1., 1.)) / PI);
    float light = .58 + .42 * max(dot(normalize(vNormal), normalize(vec3(.4, .6, 1.))), 0.);
    vec3 surface = mix(texture(uTexture, uv).rgb, vec3(.06, .11, .15), .5);
    outColor = vec4(surface * light, 1.);
}`;

const cloudFragmentShader = `#version 300 es
precision highp float;
uniform sampler2D uTexture;
in vec3 vPosition;
in vec3 vNormal;
out vec4 outColor;
const float PI = 3.14159265359;
void main() {
    vec3 position = normalize(vPosition);
    vec2 uv = vec2(atan(position.x, position.z) / (2. * PI) + .5,
                   acos(clamp(position.y, -1., 1.)) / PI);
    float coverage = texture(uTexture, uv).r;
    float light = .65 + .35 * max(dot(normalize(vNormal), normalize(vec3(.4, .6, 1.))), 0.);
    outColor = vec4(vec3(light), smoothstep(.08, .85, coverage) * .3);
}`;

/** Renders NASA's equirectangular Blue Marble image on a rotating sphere. */
export class EarthRenderer {
	private program: WebGLProgram | null = null;
	private cloudProgram: WebGLProgram | null = null;
	private vertexArray: WebGLVertexArrayObject | null = null;
	private buffers: WebGLBuffer[] = [];
	private texture: WebGLTexture | null = null;
	private cloudTexture: WebGLTexture | null = null;
	private indexCount = 0;
	private disposed = false;
	private model = mat4.create();
	private cloudModel = mat4.create();
	private cloudAngle = 0;
	public cloudsLoaded = false;
	private modelLocation: WebGLUniformLocation | null = null;
	private viewLocation: WebGLUniformLocation | null = null;
	private projectionLocation: WebGLUniformLocation | null = null;
	private textureLocation: WebGLUniformLocation | null = null;
	private cloudLocations!: {
		model: WebGLUniformLocation | null;
		view: WebGLUniformLocation | null;
		projection: WebGLUniformLocation | null;
		texture: WebGLUniformLocation | null;
	};

	constructor(private gl: WebGL2RenderingContext, onLoad: () => void, onSettled: () => void = () => undefined) {
		try {
			this.init(onLoad, onSettled);
		} catch (error) {
			this.dispose();
			throw error;
		}
	}

	private init(onLoad: () => void, onSettled: () => void): void {
		const gl = this.gl;
		this.program = createProgram(gl, [vertexShader, fragmentShader], null, { aPosition: 0 });
		if (!this.program) throw new Error("Failed to create Earth program.");
		this.modelLocation = gl.getUniformLocation(this.program, "uModel");
		this.viewLocation = gl.getUniformLocation(this.program, "uView");
		this.projectionLocation = gl.getUniformLocation(this.program, "uProjection");
		this.textureLocation = gl.getUniformLocation(this.program, "uTexture");
		this.cloudProgram = createProgram(gl, [vertexShader, cloudFragmentShader], null, { aPosition: 0 });
		if (!this.cloudProgram) throw new Error("Failed to create cloud program.");
		this.cloudLocations = {
			model: gl.getUniformLocation(this.cloudProgram, "uModel"),
			view: gl.getUniformLocation(this.cloudProgram, "uView"),
			projection: gl.getUniformLocation(this.cloudProgram, "uProjection"),
			texture: gl.getUniformLocation(this.cloudProgram, "uTexture"),
		};

		const sphere = new IcosahedronGeometry().subdivide(4).spherize();
		const indices = sphere.indexData;
		this.indexCount = indices.length;
		const vertices = makeBuffer(gl, sphere.vertexData, gl.STATIC_DRAW);
		this.buffers.push(vertices);
		const geometry = makeVertexArray(gl, [[vertices, gl.getAttribLocation(this.program, "aPosition"), 3]], indices);
		if (!geometry) throw new Error("Failed to create Earth geometry.");
		this.vertexArray = geometry.vertexArray;
		if (!geometry.indexBuffer) throw new Error("Failed to create Earth index buffer.");
		this.buffers.push(geometry.indexBuffer);

		this.texture = this.loadTexture("/earth.webp", [25, 57, 78, 255], onLoad, onSettled);
		this.cloudTexture = this.loadTexture("/earth-clouds.webp", [0, 0, 0, 255], () => {
			this.cloudsLoaded = true;
			onLoad();
		}, onSettled);
	}

	private loadTexture(src: string, placeholder: number[], onLoad: () => void, onSettled: () => void): WebGLTexture {
		const gl = this.gl;
		const texture = createAndSetupTexture(gl, gl.LINEAR, gl.LINEAR, gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(placeholder));
		const image = new Image();
		let settled = false;
		const finish = () => {
			if (this.disposed || settled) return;
			settled = true;
			onSettled();
		};
		image.onload = () => {
			if (this.disposed) return;
			try {
				gl.activeTexture(gl.TEXTURE0);
				gl.bindTexture(gl.TEXTURE_2D, texture);
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
				onLoad();
			} finally {
				finish();
			}
		};
		image.onerror = finish;
		image.src = src;
		return texture;
	}

	public advanceClouds(deltaTime: number): void {
		this.cloudAngle = (this.cloudAngle + deltaTime * 0.000025) % (2 * Math.PI);
	}

	public render(view: mat4, projection: mat4, orientation: Readonly<quat>): void {
		const gl = this.gl;
		mat4.fromQuat(this.model, orientation as quat);
		mat4.scale(this.model, this.model, [0.5, 0.5, 0.5]);
		gl.useProgram(this.program);
		gl.uniformMatrix4fv(this.modelLocation, false, this.model);
		gl.uniformMatrix4fv(this.viewLocation, false, view);
		gl.uniformMatrix4fv(this.projectionLocation, false, projection);
		gl.uniform1i(this.textureLocation, 0);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, this.texture);
		gl.bindVertexArray(this.vertexArray);
		gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0);

		if (this.cloudsLoaded) {
			mat4.fromQuat(this.cloudModel, orientation as quat);
			mat4.rotateY(this.cloudModel, this.cloudModel, this.cloudAngle);
			mat4.scale(this.cloudModel, this.cloudModel, [0.505, 0.505, 0.505]);
			gl.useProgram(this.cloudProgram);
			gl.uniformMatrix4fv(this.cloudLocations.model, false, this.cloudModel);
			gl.uniformMatrix4fv(this.cloudLocations.view, false, view);
			gl.uniformMatrix4fv(this.cloudLocations.projection, false, projection);
			gl.uniform1i(this.cloudLocations.texture, 0);
			gl.bindTexture(gl.TEXTURE_2D, this.cloudTexture);
			gl.enable(gl.BLEND);
			gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
			gl.depthMask(false);
			gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0);
			gl.depthMask(true);
			gl.disable(gl.BLEND);
		}
		gl.bindVertexArray(null);
	}

	public dispose(): void {
		this.disposed = true;
		this.buffers.forEach((buffer) => this.gl.deleteBuffer(buffer));
		this.gl.deleteVertexArray(this.vertexArray);
		this.gl.deleteTexture(this.texture);
		this.gl.deleteTexture(this.cloudTexture);
		this.gl.deleteProgram(this.program);
		this.gl.deleteProgram(this.cloudProgram);
	}
}
