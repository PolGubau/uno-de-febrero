import { vec2, vec3 } from "gl-matrix";

export class Face {
	public a: number;
	public b: number;
	public c: number;

	constructor(a: number, b: number, c: number) {
		this.a = a;
		this.b = b;
		this.c = c;
	}
}

export class Vertex {
	public position: vec3;
	public normal: vec3;
	public uv: vec2;

	constructor(x: number, y: number, z: number) {
		this.position = vec3.fromValues(x, y, z);
		this.normal = vec3.create();
		this.uv = vec2.create();
	}
}

export class Geometry {
	public vertices: Vertex[];
	public faces: Face[];

	constructor() {
		this.vertices = [];
		this.faces = [];
	}

	public addVertex(...args: number[]): this {
		for (let i = 0; i < args.length; i += 3) {
			this.vertices.push(new Vertex(args[i], args[i + 1], args[i + 2]));
		}
		return this;
	}

	public addFace(...args: number[]): this {
		for (let i = 0; i < args.length; i += 3) {
			this.faces.push(new Face(args[i], args[i + 1], args[i + 2]));
		}
		return this;
	}

	public get lastVertex(): Vertex {
		return this.vertices[this.vertices.length - 1];
	}

	public subdivide(divisions = 1): this {
		const midPointCache: Record<string, number> = {};
		let f = this.faces;

		for (let div = 0; div < divisions; ++div) {
			const newFaces = new Array<Face>(f.length * 4);

			f.forEach((face, ndx) => {
				const mAB = this.getMidPoint(face.a, face.b, midPointCache);
				const mBC = this.getMidPoint(face.b, face.c, midPointCache);
				const mCA = this.getMidPoint(face.c, face.a, midPointCache);

				const i = ndx * 4;
				newFaces[i + 0] = new Face(face.a, mAB, mCA);
				newFaces[i + 1] = new Face(face.b, mBC, mAB);
				newFaces[i + 2] = new Face(face.c, mCA, mBC);
				newFaces[i + 3] = new Face(mAB, mBC, mCA);
			});

			f = newFaces;
		}

		this.faces = f;
		return this;
	}

	public spherize(radius = 1): this {
		for (const vertex of this.vertices) {
			vec3.normalize(vertex.normal, vertex.position);
			vec3.scale(vertex.position, vertex.normal, radius);
		}
		return this;
	}

	public get data(): {
		vertices: Float32Array;
		indices: Uint16Array;
		normals: Float32Array;
		uvs: Float32Array;
	} {
		return {
			vertices: this.vertexData,
			indices: this.indexData,
			normals: this.normalData,
			uvs: this.uvData,
		};
	}

	public get vertexData(): Float32Array {
		return new Float32Array(
			this.vertices.flatMap((v) => Array.from(v.position)),
		);
	}

	public get normalData(): Float32Array {
		return new Float32Array(this.vertices.flatMap((v) => Array.from(v.normal)));
	}

	public get uvData(): Float32Array {
		return new Float32Array(this.vertices.flatMap((v) => Array.from(v.uv)));
	}

	public get indexData(): Uint16Array {
		return new Uint16Array(this.faces.flatMap((f) => [f.a, f.b, f.c]));
	}

	public getMidPoint(
		ndxA: number,
		ndxB: number,
		cache: Record<string, number>,
	): number {
		const cacheKey = ndxA < ndxB ? `k_${ndxB}_${ndxA}` : `k_${ndxA}_${ndxB}`;
		if (Object.prototype.hasOwnProperty.call(cache, cacheKey)) {
			return cache[cacheKey];
		}
		const a = this.vertices[ndxA].position;
		const b = this.vertices[ndxB].position;
		const ndx = this.vertices.length;
		cache[cacheKey] = ndx;
		this.addVertex(
			(a[0] + b[0]) * 0.5,
			(a[1] + b[1]) * 0.5,
			(a[2] + b[2]) * 0.5,
		);
		return ndx;
	}
}

export class IcosahedronGeometry extends Geometry {
	constructor() {
		super();
		const t = Math.sqrt(5) * 0.5 + 0.5;
		this.addVertex(
			-1,
			t,
			0,
			1,
			t,
			0,
			-1,
			-t,
			0,
			1,
			-t,
			0,
			0,
			-1,
			t,
			0,
			1,
			t,
			0,
			-1,
			-t,
			0,
			1,
			-t,
			t,
			0,
			-1,
			t,
			0,
			1,
			-t,
			0,
			-1,
			-t,
			0,
			1,
		).addFace(
			0,
			11,
			5,
			0,
			5,
			1,
			0,
			1,
			7,
			0,
			7,
			10,
			0,
			10,
			11,
			1,
			5,
			9,
			5,
			11,
			4,
			11,
			10,
			2,
			10,
			7,
			6,
			7,
			1,
			8,
			3,
			9,
			4,
			3,
			4,
			2,
			3,
			2,
			6,
			3,
			6,
			8,
			3,
			8,
			9,
			4,
			9,
			5,
			2,
			4,
			11,
			6,
			2,
			10,
			8,
			6,
			7,
			9,
			8,
			1,
		);
	}
}

export class PhotoGeometry extends Geometry {
	constructor() {
		super();
		this.addVertex(0, 0, 0);
		this.lastVertex.uv = vec2.fromValues(0.5, 0.5);
		for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
			this.addVertex(x, y, 0);
			this.lastVertex.uv = vec2.fromValues((x + 1) / 2, (y + 1) / 2);
		}
		this.addFace(0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1);
	}
}

export class DiscGeometry extends Geometry {
	constructor(steps = 4, radius = 1) {
		super();
		const safeSteps = Math.max(4, steps);
		const alpha = (2 * Math.PI) / safeSteps;

		// center vertex
		this.addVertex(0, 0, 0);
		this.lastVertex.uv[0] = 0.5;
		this.lastVertex.uv[1] = 0.5;

		for (let i = 0; i < safeSteps; ++i) {
			const x = Math.cos(alpha * i);
			const y = Math.sin(alpha * i);
			this.addVertex(radius * x, radius * y, 0);
			this.lastVertex.uv[0] = x * 0.5 + 0.5;
			this.lastVertex.uv[1] = y * 0.5 + 0.5;

			if (i > 0) {
				this.addFace(0, i, i + 1);
			}
		}
		this.addFace(0, safeSteps, 1);
	}
}
