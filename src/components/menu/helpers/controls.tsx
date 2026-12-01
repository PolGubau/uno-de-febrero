import { quat, vec2, vec3 } from "gl-matrix";

type UpdateCallback = (deltaTime: number) => void;

export class ArcballControl {
	private element: HTMLElement;
	private updateCallback: UpdateCallback;
	private onInteraction: () => void;
	private activePointer: number | null = null;

	public isPointerDown = false;
	public orientation = quat.create();
	public pointerRotation = quat.create();
	public rotationVelocity = 0;
	public rotationAxis = vec3.fromValues(1, 0, 0);

	public snapDirection = vec3.fromValues(0, 0, -1);
	public snapTargetDirection: vec3 | null = null;

	private pointerPos = vec2.create();
	private previousPointerPos = vec2.create();
	private _rotationVelocity = 0; // smoother rotational velocity
	private _combinedQuat = quat.create();

	private readonly EPSILON = 0.1;
	private readonly IDENTITY_QUAT = quat.create();

	constructor(element: HTMLElement, updateCallback?: UpdateCallback, onInteraction?: () => void) {
		this.element = element;
		this.updateCallback = updateCallback || (() => undefined);
		this.onInteraction = onInteraction || (() => undefined);

		element.addEventListener("pointerdown", this.handlePointerDown);
		element.addEventListener("pointerup", this.handlePointerEnd);
		element.addEventListener("pointercancel", this.handlePointerEnd);
		element.addEventListener("lostpointercapture", this.handlePointerEnd);
		element.addEventListener("pointermove", this.handlePointerMove);

		// disable default panning in touch UIs
		element.style.touchAction = "none";
	}

	public dispose(): void {
		this.element.removeEventListener("pointerdown", this.handlePointerDown);
		this.element.removeEventListener("pointerup", this.handlePointerEnd);
		this.element.removeEventListener("pointercancel", this.handlePointerEnd);
		this.element.removeEventListener("lostpointercapture", this.handlePointerEnd);
		this.element.removeEventListener("pointermove", this.handlePointerMove);
	}

	private setPointerPosition(event: PointerEvent): void {
		const rect = this.element.getBoundingClientRect();
		vec2.set(this.pointerPos, event.clientX - rect.left, event.clientY - rect.top);
	}

	private handlePointerDown = (event: PointerEvent): void => {
		if (this.activePointer !== null) return;
		this.activePointer = event.pointerId;
		this.setPointerPosition(event);
		vec2.copy(this.previousPointerPos, this.pointerPos);
		this.isPointerDown = true;
		this.element.setPointerCapture(event.pointerId);
		this.onInteraction();
	};

	private handlePointerMove = (event: PointerEvent): void => {
		if (event.pointerId !== this.activePointer) return;
		this.setPointerPosition(event);
		this.onInteraction();
	};

	private handlePointerEnd = (event: PointerEvent): void => {
		if (event.pointerId !== this.activePointer) return;
		this.activePointer = null;
		this.isPointerDown = false;
		this.onInteraction();
	};

	public update(deltaTime: number, targetFrameDuration = 16): void {
		const timeScale = deltaTime / targetFrameDuration + 0.00001;
		let angleFactor = timeScale;
		const snapRotation = quat.create();

		if (this.isPointerDown) {
			const INTENSITY = 0.3 * timeScale;
			const ANGLE_AMPLIFICATION = 5 / timeScale;

			// approximate midpoint for the pointer delta
			const midPointerPos = vec2.sub(
				vec2.create(),
				this.pointerPos,
				this.previousPointerPos,
			);
			vec2.scale(midPointerPos, midPointerPos, INTENSITY);

			if (vec2.sqrLen(midPointerPos) > this.EPSILON) {
				vec2.add(midPointerPos, this.previousPointerPos, midPointerPos);

				const p = this.project(midPointerPos);
				const q = this.project(this.previousPointerPos);
				const a = vec3.normalize(vec3.create(), p);
				const b = vec3.normalize(vec3.create(), q);

				vec2.copy(this.previousPointerPos, midPointerPos);

				angleFactor *= ANGLE_AMPLIFICATION;

				this.quatFromVectors(a, b, this.pointerRotation, angleFactor);
			} else {
				// smoothly return to identity if minimal movement
				quat.slerp(
					this.pointerRotation,
					this.pointerRotation,
					this.IDENTITY_QUAT,
					INTENSITY,
				);
			}
		} else {
			// smoothly de-rotate if the user is not dragging
			const INTENSITY = 0.1 * timeScale;
			quat.slerp(
				this.pointerRotation,
				this.pointerRotation,
				this.IDENTITY_QUAT,
				INTENSITY,
			);

			if (this.snapTargetDirection) {
				const SNAPPING_INTENSITY = 0.2;
				const a = this.snapTargetDirection;
				const b = this.snapDirection;
				const sqrDist = vec3.squaredDistance(a, b);
				const distanceFactor = Math.max(0.1, 1 - sqrDist * 10);
				angleFactor *= SNAPPING_INTENSITY * distanceFactor;
				this.quatFromVectors(a, b, snapRotation, angleFactor);
			}
		}

		// combine pointer rotation with snap rotation
		const combinedQuat = quat.multiply(
			quat.create(),
			snapRotation,
			this.pointerRotation,
		);
		this.orientation = quat.multiply(
			quat.create(),
			combinedQuat,
			this.orientation,
		);
		quat.normalize(this.orientation, this.orientation);

		const RA_INTENSITY = 0.8 * timeScale;
		quat.slerp(
			this._combinedQuat,
			this._combinedQuat,
			combinedQuat,
			RA_INTENSITY,
		);
		quat.normalize(this._combinedQuat, this._combinedQuat);

		const rad = Math.acos(this._combinedQuat[3]) * 2.0;
		const s = Math.sin(rad / 2.0);
		let rv = 0;
		if (s > 0.000001) {
			rv = rad / (2 * Math.PI);
			this.rotationAxis[0] = this._combinedQuat[0] / s;
			this.rotationAxis[1] = this._combinedQuat[1] / s;
			this.rotationAxis[2] = this._combinedQuat[2] / s;
		}

		const RV_INTENSITY = 0.5 * timeScale;
		this._rotationVelocity += (rv - this._rotationVelocity) * RV_INTENSITY;
		this.rotationVelocity = this._rotationVelocity / timeScale;

		this.updateCallback(deltaTime);
	}

	private quatFromVectors(
		a: vec3,
		b: vec3,
		out: quat,
		angleFactor = 1,
	): { q: quat; axis: vec3; angle: number } {
		const axis = vec3.cross(vec3.create(), a, b);
		vec3.normalize(axis, axis);
		const d = Math.max(-1, Math.min(1, vec3.dot(a, b)));
		const angle = Math.acos(d) * angleFactor;
		quat.setAxisAngle(out, axis, angle);
		return { q: out, axis, angle };
	}

	private project(pos: vec2): vec3 {
		const r = 2;
		const w = this.element.clientWidth;
		const h = this.element.clientHeight;
		const s = Math.max(w, h) - 1;

		// map to [-1, 1]
		const x = (2 * pos[0] - w - 1) / s;
		const y = (2 * pos[1] - h - 1) / s;
		let z = 0;
		const xySq = x * x + y * y;
		const rSq = r * r;

		if (xySq <= rSq / 2.0) {
			z = Math.sqrt(rSq - xySq);
		} else {
			z = rSq / Math.sqrt(xySq);
		}
		// note the negative x to make it a bit more intuitive (drag right to rotate right, etc.)
		return vec3.fromValues(-x, y, z);
	}
}
