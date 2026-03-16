type Vec3 = { x: number; y: number; z: number };

export type ShapeType = 'cube' | 'tetrahedron' | 'octahedron' | 'dodecahedron' | 'icosahedron';

export interface ShapeFace {
  vertices: Vec3[];
  center: Vec3;
  normal: Vec3;
  u: Vec3;
  v: Vec3;
  radius: number;
}

export interface ShapeDefinition {
  type: ShapeType;
  label: string;
  vertices: Vec3[];
  faces: ShapeFace[];
  edges: Array<[number, number]>;
}

const normalize = (v: Vec3): Vec3 => {
  const len = Math.hypot(v.x, v.y, v.z);
  return len > 0 ? { x: v.x / len, y: v.y / len, z: v.z / len } : { x: 0, y: 0, z: 1 };
};

const centroid = (verts: Vec3[]): Vec3 => {
  const n = verts.length;
  let x = 0, y = 0, z = 0;
  for (const v of verts) { x += v.x; y += v.y; z += v.z; }
  return { x: x / n, y: y / n, z: z / n };
};

const faceNormal = (a: Vec3, b: Vec3, c: Vec3): Vec3 => {
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
  const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
  return normalize({ x: uy * vz - uz * vy, y: uz * vx - ux * vz, z: ux * vy - uy * vx });
};

const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x
});

const dot3 = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;

const buildFace = (allVerts: Vec3[], indices: number[]): ShapeFace => {
  const verts = indices.map(i => allVerts[i]);
  const center = centroid(verts);
  const normal = faceNormal(verts[0], verts[1], verts[2]);
  // Ensure normal points outward (away from origin)
  const d = normal.x * center.x + normal.y * center.y + normal.z * center.z;
  const n = d < 0 ? { x: -normal.x, y: -normal.y, z: -normal.z } : normal;

  // Compute u/v basis vectors in the face plane
  const edge = { x: verts[1].x - verts[0].x, y: verts[1].y - verts[0].y, z: verts[1].z - verts[0].z };
  const u = normalize(edge);
  const v = normalize(cross(n, u));

  // Compute radius: max extent from center along u or v
  let maxExtent = 0;
  for (const vert of verts) {
    const du = Math.abs(dot3({ x: vert.x - center.x, y: vert.y - center.y, z: vert.z - center.z }, u));
    const dv = Math.abs(dot3({ x: vert.x - center.x, y: vert.y - center.y, z: vert.z - center.z }, v));
    maxExtent = Math.max(maxExtent, du, dv);
  }

  return { vertices: verts, center, normal: n, u, v, radius: maxExtent > 0 ? maxExtent : 1 };
};

const edgesFromFaces = (faceIndices: number[][]): Array<[number, number]> => {
  const seen = new Set<string>();
  const edges: Array<[number, number]> = [];
  for (const face of faceIndices) {
    for (let i = 0; i < face.length; i++) {
      const a = face[i];
      const b = face[(i + 1) % face.length];
      const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
      if (!seen.has(key)) {
        seen.add(key);
        edges.push([Math.min(a, b), Math.max(a, b)]);
      }
    }
  }
  return edges;
};

const buildTetrahedron = (): ShapeDefinition => {
  const a = 1;
  const vertices: Vec3[] = [
    { x: a, y: a, z: a },
    { x: a, y: -a, z: -a },
    { x: -a, y: a, z: -a },
    { x: -a, y: -a, z: a }
  ];
  const faceIndices = [[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]];
  const faces = faceIndices.map(fi => buildFace(vertices, fi));
  return { type: 'tetrahedron', label: 'Tetrahedron', vertices, faces, edges: edgesFromFaces(faceIndices) };
};

const buildOctahedron = (): ShapeDefinition => {
  const vertices: Vec3[] = [
    { x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 },
    { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 }
  ];
  const faceIndices = [
    [0, 2, 4], [0, 4, 3], [0, 3, 5], [0, 5, 2],
    [1, 4, 2], [1, 3, 4], [1, 5, 3], [1, 2, 5]
  ];
  const faces = faceIndices.map(fi => buildFace(vertices, fi));
  return { type: 'octahedron', label: 'Octahedron', vertices, faces, edges: edgesFromFaces(faceIndices) };
};

const buildDodecahedron = (): ShapeDefinition => {
  const phi = (1 + Math.sqrt(5)) / 2;
  const invPhi = 1 / phi;
  const vertices: Vec3[] = [
    // cube vertices
    { x: 1, y: 1, z: 1 }, { x: 1, y: 1, z: -1 },
    { x: 1, y: -1, z: 1 }, { x: 1, y: -1, z: -1 },
    { x: -1, y: 1, z: 1 }, { x: -1, y: 1, z: -1 },
    { x: -1, y: -1, z: 1 }, { x: -1, y: -1, z: -1 },
    // rectangles on XY plane
    { x: 0, y: invPhi, z: phi }, { x: 0, y: invPhi, z: -phi },
    { x: 0, y: -invPhi, z: phi }, { x: 0, y: -invPhi, z: -phi },
    // rectangles on XZ plane
    { x: invPhi, y: phi, z: 0 }, { x: invPhi, y: -phi, z: 0 },
    { x: -invPhi, y: phi, z: 0 }, { x: -invPhi, y: -phi, z: 0 },
    // rectangles on YZ plane
    { x: phi, y: 0, z: invPhi }, { x: phi, y: 0, z: -invPhi },
    { x: -phi, y: 0, z: invPhi }, { x: -phi, y: 0, z: -invPhi }
  ];
  const faceIndices = [
    [0, 8, 10, 2, 16], [0, 16, 17, 1, 12], [0, 12, 14, 4, 8],
    [1, 17, 3, 11, 9], [1, 9, 5, 14, 12], [2, 10, 6, 15, 13],
    [2, 13, 3, 17, 16], [3, 13, 15, 7, 11], [4, 14, 5, 19, 18],
    [4, 18, 6, 10, 8], [5, 9, 11, 7, 19], [6, 18, 19, 7, 15]
  ];
  const faces = faceIndices.map(fi => buildFace(vertices, fi));
  return { type: 'dodecahedron', label: 'Dodecahedron', vertices, faces, edges: edgesFromFaces(faceIndices) };
};

const buildIcosahedron = (): ShapeDefinition => {
  const phi = (1 + Math.sqrt(5)) / 2;
  const vertices: Vec3[] = [
    { x: 0, y: 1, z: phi }, { x: 0, y: 1, z: -phi },
    { x: 0, y: -1, z: phi }, { x: 0, y: -1, z: -phi },
    { x: 1, y: phi, z: 0 }, { x: 1, y: -phi, z: 0 },
    { x: -1, y: phi, z: 0 }, { x: -1, y: -phi, z: 0 },
    { x: phi, y: 0, z: 1 }, { x: phi, y: 0, z: -1 },
    { x: -phi, y: 0, z: 1 }, { x: -phi, y: 0, z: -1 }
  ];
  const faceIndices = [
    [0, 2, 8], [0, 8, 4], [0, 4, 6], [0, 6, 10], [0, 10, 2],
    [2, 5, 8], [8, 5, 9], [8, 9, 4], [4, 9, 1], [4, 1, 6],
    [6, 1, 11], [6, 11, 10], [10, 11, 7], [10, 7, 2], [2, 7, 5],
    [3, 5, 7], [3, 9, 5], [3, 1, 9], [3, 11, 1], [3, 7, 11]
  ];
  const faces = faceIndices.map(fi => buildFace(vertices, fi));
  return { type: 'icosahedron', label: 'Icosahedron', vertices, faces, edges: edgesFromFaces(faceIndices) };
};

const SHAPE_CACHE = new Map<ShapeType, ShapeDefinition>();

export const getShapeDefinition = (type: ShapeType): ShapeDefinition => {
  const cached = SHAPE_CACHE.get(type);
  if (cached) return cached;

  let shape: ShapeDefinition;
  switch (type) {
    case 'tetrahedron': shape = buildTetrahedron(); break;
    case 'octahedron': shape = buildOctahedron(); break;
    case 'dodecahedron': shape = buildDodecahedron(); break;
    case 'icosahedron': shape = buildIcosahedron(); break;
    default: throw new Error(`Unknown shape type: ${type}`);
  }

  SHAPE_CACHE.set(type, shape);
  return shape;
};

export const SHAPE_TYPES: ShapeType[] = ['cube', 'tetrahedron', 'octahedron', 'dodecahedron', 'icosahedron'];
