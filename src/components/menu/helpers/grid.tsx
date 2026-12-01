import { mat4, quat, vec2, vec3 } from "gl-matrix";
import { ArcballControl } from "./controls";
import {
	createAndSetupTexture,
	createProgram,
	makeBuffer,
	makeVertexArray,
	resizeCanvasToDisplaySize,
} from "./webgl-helpers";
import { DiscGeometry, IcosahedronGeometry } from "./geometries";
import { discFragShaderSource, discVertShaderSource } from "./shaders";
import { EarthRenderer } from "./earth";
import { SpaceRenderer } from "./space";

export interface MenuItem {
	image: string;
	title: string;
	date?: Date;
	locale?: Intl.LocalesArgument;
}

export type ActiveItemCallback = (index: number) => void;
export type MovementChangeCallback = (isMoving: boolean) => void;
export type InitCallback = (instance: InfiniteGridMenu) => void;

export interface Camera {
	matrix: mat4;
	near: number;
	far: number;
	fov: number;
	aspect: number;
	position: vec3;
	up: vec3;
	matrices: {
		view: mat4;
		projection: mat4;
		inversProjection: mat4;
	};
}

export class InfiniteGridMenu {
	private gl: WebGL2RenderingContext | null = null;
	private discProgram: WebGLProgram | null = null;
	private discVAO: WebGLVertexArrayObject | null = null;
	private geometryBuffers: WebGLBuffer[] = [];
	private discBuffers!: {
		vertices: Float32Array;
		indices: Uint16Array;
		normals: Float32Array;
		uvs: Float32Array;
	};
	private icoGeo!: IcosahedronGeometry;
	private discGeo!: DiscGeometry;
	private worldMatrix = mat4.create();
	private tex: WebGLTexture | null = null;
	private earth: EarthRenderer | null = null;
	private space: SpaceRenderer | null = null;
	private control!: ArcballControl;

	private discLocations!: {
		aModelPosition: number;
		aModelUvs: number;
		aInstanceMatrix: number;
		uWorldMatrix: WebGLUniformLocation | null;
		uViewMatrix: WebGLUniformLocation | null;
		uProjectionMatrix: WebGLUniformLocation | null;
		uCameraPosition: WebGLUniformLocation | null;
		uScaleFactor: WebGLUniformLocation | null;
		uTex: WebGLUniformLocation | null;
		uFrames: WebGLUniformLocation | null;
		uItemCount: WebGLUniformLocation | null;
		uAtlasSize: WebGLUniformLocation | null;
	};

	private viewportSize = vec2.create();
	private drawBufferSize = vec2.create();

	private discInstances!: {
		matricesArray: Float32Array;
		matrices: Float32Array[];
		buffer: WebGLBuffer | null;
	};

	private instancePositions: vec3[] = [];
	private DISC_INSTANCE_COUNT = 0;
	private atlasSize = 1;

	private _time = 0;
	private _deltaTime = 0;
	private _deltaFrames = 0;
	private _frames = 0;

	private movementActive = true;
	private frameId: number | null = null;
	private disposed = false;
	private pendingAssets = 0;
	private readyNotified = false;
	private reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

	private TARGET_FRAME_DURATION = 1000 / 60; // 60 fps
	private SPHERE_RADIUS = 2;
	private readonly CAMERA_REST_Z = 3;
	private readonly CAMERA_DRAG_Z = 3.8;

	public camera: Camera = {
		matrix: mat4.create(),
		near: 0.1,
		far: 40,
		fov: Math.PI / 4,
		aspect: 1,
		position: vec3.fromValues(0, 0, this.CAMERA_REST_Z),
		up: vec3.fromValues(0, 1, 0),
		matrices: {
			view: mat4.create(),
			projection: mat4.create(),
			inversProjection: mat4.create(),
		},
	};

	public scaleFactor = 1.0;

	constructor(
		private canvas: HTMLCanvasElement,
		private items: MenuItem[],
		private onActiveItemChange: ActiveItemCallback,
		private onMovementChange: MovementChangeCallback,
		onInit?: InitCallback,
		private interactionArea: HTMLElement = canvas,
		private onReady: () => void = () => undefined,
	) {
		try {
			this.init(onInit);
		} catch (error) {
			this.dispose();
			throw error;
		}
	}

	public resize(): void {
		resizeCanvasToDisplaySize(this.canvas);
		if (!this.gl) return;
		this.updateProjectionMatrix();
		this.run();
	}

	public run(): void {
		if (this.disposed || this.frameId !== null || document.hidden) return;
		this.frameId = requestAnimationFrame(this.renderFrame);
	}

	public dispose(): void {
		this.disposed = true;
		if (this.frameId !== null) cancelAnimationFrame(this.frameId);
		this.frameId = null;
		document.removeEventListener("visibilitychange", this.handleVisibilityChange);
		this.reducedMotion.removeEventListener("change", this.handleMotionPreferenceChange);
		this.control?.dispose();
		if (!this.gl) return;
		this.earth?.dispose();
		this.space?.dispose();
		this.geometryBuffers.forEach((buffer) => this.gl?.deleteBuffer(buffer));
		this.gl.deleteBuffer(this.discInstances?.buffer ?? null);
		this.gl.deleteVertexArray(this.discVAO);
		this.gl.deleteTexture(this.tex);
		this.gl.deleteProgram(this.discProgram);
	}

	private handleVisibilityChange = (): void => {
		if (document.hidden) {
			if (this.frameId !== null) cancelAnimationFrame(this.frameId);
			this.frameId = null;
			this._time = 0;
		} else {
			this.run();
		}
	};

	private handleMotionPreferenceChange = (): void => {
		this.run();
	};

	private renderFrame = (time: number): void => {
		this.frameId = null;
		if (this.disposed || document.hidden) return;
		this._deltaTime = this._time ? Math.min(32, time - this._time) : this.TARGET_FRAME_DURATION;
		this._time = time;
		this._deltaFrames = this._deltaTime / this.TARGET_FRAME_DURATION;
		this._frames += this._deltaFrames;

		if (this.movementActive) this.animate(this._deltaTime);
		if (!this.reducedMotion.matches) {
			this.space?.advance(this._deltaTime);
			if (this.earth?.cloudsLoaded) this.earth.advanceClouds(this._deltaTime);
		}
		this.render();
		if (!this.readyNotified && this.pendingAssets === 0) {
			this.readyNotified = true;
			this.onReady();
		}

		const snapTarget = this.control.snapTargetDirection;
		const settled = !this.control.isPointerDown && snapTarget !== null &&
			vec3.squaredDistance(snapTarget, this.control.snapDirection) < 0.0001 &&
			Math.abs(this.control.rotationVelocity) < 0.0001 &&
			Math.abs(this.camera.position[2] - this.CAMERA_REST_Z) < 0.001;
		this.setMovementActive(!settled);
		if (!settled || (this.space && !this.reducedMotion.matches)) this.run();
		else this._time = 0;
	};

	private setMovementActive(isMoving: boolean): void {
		if (isMoving === this.movementActive) return;
		this.movementActive = isMoving;
		this.onMovementChange(isMoving);
	}

	private init(onInit?: InitCallback): void {
		const gl = this.canvas.getContext("webgl2", {
			antialias: true,
			alpha: true,
			premultipliedAlpha: false,
		});
		if (!gl) {
			throw new Error("No WebGL 2 context!");
		}
		this.gl = gl;

		vec2.set(
			this.viewportSize,
			this.canvas.clientWidth,
			this.canvas.clientHeight,
		);
		vec2.clone(this.drawBufferSize);

		this.discProgram = createProgram(
			gl,
			[discVertShaderSource, discFragShaderSource],
			null,
			{
				aModelPosition: 0,
				aModelNormal: 1, // not used in the code, but let's keep the location
				aModelUvs: 2,
				aInstanceMatrix: 3,
			},
		);

		const discProgram = this.discProgram;
		if (!discProgram) throw new Error("Failed to create WebGL program.");

		this.discLocations = {
			aModelPosition: gl.getAttribLocation(discProgram, "aModelPosition"),
			aModelUvs: gl.getAttribLocation(discProgram, "aModelUvs"),
			aInstanceMatrix: gl.getAttribLocation(discProgram, "aInstanceMatrix"),
			uWorldMatrix: gl.getUniformLocation(discProgram, "uWorldMatrix"),
			uViewMatrix: gl.getUniformLocation(discProgram, "uViewMatrix"),
			uProjectionMatrix: gl.getUniformLocation(
				discProgram,
				"uProjectionMatrix",
			),
			uCameraPosition: gl.getUniformLocation(discProgram, "uCameraPosition"),
			uScaleFactor: gl.getUniformLocation(discProgram, "uScaleFactor"),
			uTex: gl.getUniformLocation(discProgram, "uTex"),
			uFrames: gl.getUniformLocation(discProgram, "uFrames"),
			uItemCount: gl.getUniformLocation(discProgram, "uItemCount"),
			uAtlasSize: gl.getUniformLocation(discProgram, "uAtlasSize"),
		};

		// Geometry
		this.discGeo = new DiscGeometry(56, 1);
		this.discBuffers = this.discGeo.data;
		const vertexBuffer = makeBuffer(gl, this.discBuffers.vertices, gl.STATIC_DRAW);
		const uvBuffer = makeBuffer(gl, this.discBuffers.uvs, gl.STATIC_DRAW);
		this.geometryBuffers.push(vertexBuffer, uvBuffer);
		const geometry = makeVertexArray(
			gl,
			[
				[
					vertexBuffer,
					this.discLocations.aModelPosition,
					3,
				],
				[
					uvBuffer,
					this.discLocations.aModelUvs,
					2,
				],
			],
			this.discBuffers.indices,
		);
		if (!geometry) throw new Error("Failed to create WebGL geometry.");
		this.discVAO = geometry.vertexArray;
		if (geometry.indexBuffer) this.geometryBuffers.push(geometry.indexBuffer);

		this.icoGeo = new IcosahedronGeometry();
		this.icoGeo.subdivide(1).spherize(this.SPHERE_RADIUS);
		this.instancePositions = this.icoGeo.vertices.map((v) => v.position);
		this.DISC_INSTANCE_COUNT = this.icoGeo.vertices.length;
		this.initDiscInstances(this.DISC_INSTANCE_COUNT);

		// Texture
		this.pendingAssets = this.items.length + 2;
		this.initTexture();
		this.earth = new EarthRenderer(gl, () => this.run(), this.assetSettled);
		this.space = new SpaceRenderer(gl);

		// Arcball
		this.control = new ArcballControl(this.interactionArea, (deltaTime) =>
			this.onControlUpdate(deltaTime), () => {
				this.setMovementActive(true);
				this.run();
			},
		);
		document.addEventListener("visibilitychange", this.handleVisibilityChange);
		this.reducedMotion.addEventListener("change", this.handleMotionPreferenceChange);

		this.updateCameraMatrix();
		this.updateProjectionMatrix();

		// Ensure correct size on first load
		this.resize();

		if (onInit) {
			onInit(this);
		}
	}

	private assetSettled = (): void => {
		if (this.disposed) return;
		this.pendingAssets--;
		if (this.pendingAssets === 0) this.run();
	};

	private initTexture(): void {
		if (!this.gl) return;
		const gl = this.gl;
		this.tex = createAndSetupTexture(
			gl,
			gl.LINEAR,
			gl.LINEAR,
			gl.CLAMP_TO_EDGE,
			gl.CLAMP_TO_EDGE,
		);
		const itemCount = Math.max(1, this.items.length); // ensure at least 1 item
		this.atlasSize = Math.ceil(Math.sqrt(itemCount)); // square atlas
		const cellSize = 512;
		const atlas = document.createElement("canvas");
		atlas.width = this.atlasSize * cellSize;
		atlas.height = this.atlasSize * cellSize;
		const atlasContext = atlas.getContext("2d");
		const cell = document.createElement("canvas");
		cell.width = cellSize;
		cell.height = cellSize;
		const cellContext = cell.getContext("2d");
		if (!atlasContext || !cellContext) throw new Error("Failed to create photo atlas.");
		atlasContext.fillStyle = "#dee2db";
		atlasContext.fillRect(0, 0, atlas.width, atlas.height);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);

		this.items.forEach((item, i) => {
			const img = new Image();
			let settled = false;
			const finish = () => {
				if (settled) return;
				settled = true;
				this.assetSettled();
			};
			img.crossOrigin = "anonymous";
			img.onload = () => {
				if (this.disposed) return;
				try {
					const x = (i % this.atlasSize) * cellSize;
					const y = Math.floor(i / this.atlasSize) * cellSize;
					const size = Math.min(img.width, img.height);
					cellContext.clearRect(0, 0, cellSize, cellSize);
					cellContext.drawImage(
						img,
						(img.width - size) / 2,
						(img.height - size) / 2,
						size,
						size,
						0,
						0,
						cellSize,
						cellSize,
					);
					gl.bindTexture(gl.TEXTURE_2D, this.tex);
					gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, cell);
					this.run();
				} finally {
					finish();
				}
			};
			// A missing image leaves its placeholder without blocking the others.
			img.onerror = finish;
			img.src = item.image;
		});
	}

	private initDiscInstances(count: number): void {
		if (!this.gl || !this.discVAO) return;
		const gl = this.gl;

		const matricesArray = new Float32Array(count * 16);
		const matrices: Float32Array[] = [];
		for (let i = 0; i < count; ++i) {
			const instanceMatrixArray = new Float32Array(
				matricesArray.buffer,
				i * 16 * 4,
				16,
			);
			mat4.identity(instanceMatrixArray as unknown as mat4);
			matrices.push(instanceMatrixArray);
		}

		this.discInstances = {
			matricesArray,
			matrices,
			buffer: gl.createBuffer(),
		};

		gl.bindVertexArray(this.discVAO);
		gl.bindBuffer(gl.ARRAY_BUFFER, this.discInstances.buffer);
		gl.bufferData(
			gl.ARRAY_BUFFER,
			this.discInstances.matricesArray.byteLength,
			gl.DYNAMIC_DRAW,
		);

		const mat4AttribSlotCount = 4;
		const bytesPerMatrix = 16 * 4; // 16 floats, 4 bytes each
		for (let j = 0; j < mat4AttribSlotCount; ++j) {
			const loc = this.discLocations.aInstanceMatrix + j;
			gl.enableVertexAttribArray(loc);
			gl.vertexAttribPointer(
				loc, // location
				4, // size
				gl.FLOAT,
				false,
				bytesPerMatrix,
				j * 4 * 4,
			);
			gl.vertexAttribDivisor(loc, 1);
		}
		gl.bindBuffer(gl.ARRAY_BUFFER, null);
		gl.bindVertexArray(null);
	}

	private animate(deltaTime: number): void {
		if (!this.gl) return;
		this.control.update(deltaTime, this.TARGET_FRAME_DURATION);
		const globeBlend = Math.min(1, Math.max(0,
			(this.camera.position[2] - this.CAMERA_REST_Z) / (this.CAMERA_DRAG_Z - this.CAMERA_REST_Z),
		));

		const positions = this.instancePositions.map((p) =>
			vec3.transformQuat(vec3.create(), p, this.control.orientation),
		);
		positions.forEach((p, ndx) => {
			const displayPosition = vec3.normalize(vec3.create(), p);

			// Expand the same spherical layout at rest, enlarging only the centered photo.
			const frontness = Math.max(0, -p[2] / this.SPHERE_RADIUS);
			const restingScale = 0.05 + 0.34 * frontness ** 20;
			const finalScale = restingScale + (0.10 - restingScale) * globeBlend;
			const radius = 0.82 + (0.54 - 0.82) * globeBlend;
			const matrix = mat4.create();

			// Keep each photo attached to its direction on the globe throughout the transition.
			mat4.multiply(
				matrix,
				matrix,
				mat4.fromTranslation(mat4.create(), vec3.scale(vec3.create(), displayPosition, -radius)),
			);
			mat4.multiply(
				matrix,
				matrix,
				mat4.targetTo(mat4.create(), [0, 0, 0], displayPosition, [0, 1, 0]),
			);
			mat4.multiply(
				matrix,
				matrix,
				mat4.fromScaling(mat4.create(), [finalScale, finalScale, finalScale]),
			);

			mat4.copy(this.discInstances.matrices[ndx], matrix);
		});

		// Update instance buffer
		this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.discInstances.buffer);
		this.gl.bufferSubData(
			this.gl.ARRAY_BUFFER,
			0,
			this.discInstances.matricesArray,
		);
		this.gl.bindBuffer(this.gl.ARRAY_BUFFER, null);

	}

	private render(): void {
		if (!this.gl || !this.discProgram) return;
		if (!this.canvas.clientWidth || !this.canvas.clientHeight || !this.interactionArea.clientWidth || !this.interactionArea.clientHeight) return;
		const gl = this.gl;

		gl.enable(gl.CULL_FACE);
		gl.enable(gl.DEPTH_TEST);

		gl.clearColor(0, 0, 0, 0);
		gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
		gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
		this.space?.render(this.control.orientation, this.canvas.clientWidth / this.canvas.clientHeight);
		// Space is a background: never let distant objects cover Earth or photos.
		gl.clear(gl.DEPTH_BUFFER_BIT);
		const canvasRect = this.canvas.getBoundingClientRect();
		const areaRect = this.interactionArea.getBoundingClientRect();
		const scaleX = gl.drawingBufferWidth / canvasRect.width;
		const scaleY = gl.drawingBufferHeight / canvasRect.height;
		gl.viewport(
			Math.round((areaRect.left - canvasRect.left) * scaleX),
			Math.round((canvasRect.bottom - areaRect.bottom) * scaleY),
			Math.round(areaRect.width * scaleX),
			Math.round(areaRect.height * scaleY),
		);
		this.earth?.render(this.camera.matrices.view, this.camera.matrices.projection, this.control.orientation);
		gl.useProgram(this.discProgram);

		gl.uniformMatrix4fv(
			this.discLocations.uWorldMatrix,
			false,
			this.worldMatrix,
		);
		gl.uniformMatrix4fv(
			this.discLocations.uViewMatrix,
			false,
			this.camera.matrices.view,
		);
		gl.uniformMatrix4fv(
			this.discLocations.uProjectionMatrix,
			false,
			this.camera.matrices.projection,
		);
		gl.uniform3f(
			this.discLocations.uCameraPosition,
			this.camera.position[0],
			this.camera.position[1],
			this.camera.position[2],
		);
		gl.uniform1i(this.discLocations.uItemCount, this.items.length);
		gl.uniform1i(this.discLocations.uAtlasSize, this.atlasSize);

		gl.uniform1f(this.discLocations.uFrames, this._frames);
		gl.uniform1f(this.discLocations.uScaleFactor, this.scaleFactor);

		gl.uniform1i(this.discLocations.uTex, 0);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, this.tex);

		gl.bindVertexArray(this.discVAO);
		gl.drawElementsInstanced(
			gl.TRIANGLES,
			this.discBuffers.indices.length,
			gl.UNSIGNED_SHORT,
			0,
			this.DISC_INSTANCE_COUNT,
		);
		gl.bindVertexArray(null);
	}

	private updateCameraMatrix(): void {
		mat4.targetTo(
			this.camera.matrix,
			this.camera.position,
			[0, 0, 0],
			this.camera.up,
		);
		mat4.invert(this.camera.matrices.view, this.camera.matrix);
	}

	private updateProjectionMatrix(): void {
		if (!this.gl) return;
		if (!this.interactionArea.clientWidth || !this.interactionArea.clientHeight) return;
		this.camera.aspect = this.interactionArea.clientWidth / this.interactionArea.clientHeight;
		const height = this.SPHERE_RADIUS * 0.35;
		const distance = this.CAMERA_REST_Z;
		if (this.camera.aspect > 1) {
			this.camera.fov = 2 * Math.atan(height / distance);
		} else {
			this.camera.fov = 2 * Math.atan(height / this.camera.aspect / distance);
		}
		mat4.perspective(
			this.camera.matrices.projection,
			this.camera.fov,
			this.camera.aspect,
			this.camera.near,
			this.camera.far,
		);
		mat4.invert(
			this.camera.matrices.inversProjection,
			this.camera.matrices.projection,
		);
	}

	private onControlUpdate(deltaTime: number): void {
		const timeScale = deltaTime / this.TARGET_FRAME_DURATION + 0.0001;
		let damping = 5 / timeScale;
		let cameraTargetZ = this.CAMERA_REST_Z;

		// handle snapping to nearest item if not dragging
		if (!this.control.isPointerDown) {
			const nearestVertexIndex = this.findNearestVertexIndex();
			const itemIndex = nearestVertexIndex % Math.max(1, this.items.length);
			this.onActiveItemChange(itemIndex);
			const snapDirection = vec3.normalize(
				vec3.create(),
				this.getVertexWorldPosition(nearestVertexIndex),
			);
			this.control.snapTargetDirection = snapDirection;
		} else {
			// Pull back to reveal the globe without making the zoom depend on drag speed.
			cameraTargetZ = this.CAMERA_DRAG_Z;
			damping = 7 / timeScale;
		}

		this.camera.position[2] +=
			(cameraTargetZ - this.camera.position[2]) / damping;
		this.updateCameraMatrix();
	}

	private findNearestVertexIndex(): number {
		const n = this.control.snapDirection;
		const inversOrientation = quat.conjugate(
			quat.create(),
			this.control.orientation,
		);
		const nt = vec3.transformQuat(vec3.create(), n, inversOrientation);

		let maxD = -1;
		let nearestVertexIndex = 0;
		for (let i = 0; i < this.instancePositions.length; ++i) {
			const d = vec3.dot(nt, this.instancePositions[i]);
			if (d > maxD) {
				maxD = d;
				nearestVertexIndex = i;
			}
		}
		return nearestVertexIndex;
	}

	private getVertexWorldPosition(index: number): vec3 {
		const nearestVertexPos = this.instancePositions[index];
		return vec3.transformQuat(
			vec3.create(),
			nearestVertexPos,
			this.control.orientation,
		);
	}
}
