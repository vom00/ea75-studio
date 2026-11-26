// Types for the part of three.js the 3D preview uses (three 0.187). Written by hand so the app does not install
// @types/three, which brings 8.7 MB of further packages (TweenJS among them) that the preview never loads.
// Only what Keyboard3D.tsx calls is declared; add to it when the preview uses more of three.
declare module 'three' {
  export const SRGBColorSpace: string;
  export const NearestFilter: number;

  export class Vector2 {
    constructor(x?: number, y?: number);
    x: number; y: number;
    set(x: number, y: number): this;
  }
  export class Vector3 {
    constructor(x?: number, y?: number, z?: number);
    x: number; y: number; z: number;
    set(x: number, y: number, z: number): this;
    copy(v: Vector3): this;
    project(camera: Camera): this;
  }
  export class Color {
    constructor(color?: string | number);
    setRGB(r: number, g: number, b: number, colorSpace?: string): this;
  }
  export class Matrix4 {
    makeTranslation(x: number, y: number, z: number): this;
  }

  export class Object3D {
    position: Vector3;
    add(...objects: Object3D[]): this;
    updateMatrixWorld(force?: boolean): void;
  }
  export class Group extends Object3D {}
  export class Scene extends Object3D {}
  export class Camera extends Object3D {}
  export class PerspectiveCamera extends Camera {
    constructor(fov?: number, aspect?: number, near?: number, far?: number);
    aspect: number;
    updateProjectionMatrix(): void;
    lookAt(target: Vector3): void;
  }

  export class BufferGeometry {
    rotateX(angle: number): this;
    translate(x: number, y: number, z: number): this;
    dispose(): void;
  }
  export class Path {
    moveTo(x: number, y: number): this;
    lineTo(x: number, y: number): this;
    quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): this;
  }
  export class Shape extends Path {
    holes: Path[];
  }
  export class ExtrudeGeometry extends BufferGeometry {
    constructor(shapes: Shape, options?: {
      depth?: number; bevelEnabled?: boolean; bevelThickness?: number; bevelSize?: number; bevelSegments?: number;
      curveSegments?: number; steps?: number;
    });
  }
  export class PlaneGeometry extends BufferGeometry {
    constructor(width?: number, height?: number);
  }

  export class Texture {
    colorSpace: string;
    magFilter: number;
    minFilter: number;
    generateMipmaps: boolean;
    anisotropy: number;
    needsUpdate: boolean;
    dispose(): void;
  }
  export class CanvasTexture extends Texture {
    constructor(canvas: HTMLCanvasElement);
  }

  interface MaterialParameters {
    color?: string | number;
    map?: Texture | null;
    alphaMap?: Texture | null;
    transparent?: boolean;
    opacity?: number;
    depthWrite?: boolean;
    toneMapped?: boolean;
  }
  export class Material {
    dispose(): void;
  }
  export class MeshBasicMaterial extends Material {
    constructor(parameters?: MaterialParameters);
  }
  export class MeshLambertMaterial extends Material {
    constructor(parameters?: MaterialParameters);
  }

  export class Mesh extends Object3D {
    constructor(geometry?: BufferGeometry, material?: Material);
    renderOrder: number;
  }
  export class InstancedMesh extends Mesh {
    constructor(geometry: BufferGeometry, material: Material, count: number);
    instanceMatrix: { needsUpdate: boolean };
    instanceColor: { needsUpdate: boolean } | null;
    setMatrixAt(index: number, matrix: Matrix4): void;
    setColorAt(index: number, color: Color): void;
    computeBoundingSphere(): void;
    dispose(): this;
  }

  export class Light extends Object3D {
    intensity: number;
  }
  export class AmbientLight extends Light {
    constructor(color?: string | number, intensity?: number);
  }
  export class DirectionalLight extends Light {
    constructor(color?: string | number, intensity?: number);
  }

  export interface Intersection {
    distance: number;
    object: Object3D;
    instanceId?: number;
  }
  export class Raycaster {
    setFromCamera(coords: Vector2, camera: Camera): void;
    intersectObjects(objects: Object3D[], recursive?: boolean): Intersection[];
  }

  export class WebGLRenderer {
    constructor(parameters?: { canvas?: HTMLCanvasElement; antialias?: boolean; alpha?: boolean; powerPreference?: string });
    capabilities: { getMaxAnisotropy(): number };
    setPixelRatio(ratio: number): void;
    setSize(width: number, height: number, updateStyle?: boolean): void;
    setClearColor(color: string | number, alpha?: number): void;
    render(scene: Object3D, camera: Camera): void;
    dispose(): void;
    forceContextLoss(): void;
  }
}
