import * as THREE from 'three';

/**
 * GPU-bakes a seamless tileable 64^3 RGBA8 3D cloud noise texture into a WebGL3DRenderTarget
 * (<0.5ms GPU, 0ms CPU boot, 1 MB VRAM).
 *   R, G, B = 3 decorrelated C2-quintic periodic value-noise channels (period 8 -> 8 texels/cell)
 *   A       = pre-combined dual-octave fine billow (period 8 weight 0.44 + period 16 weight 0.11, normalized / 0.55)
 * Returns the WebGL3DRenderTarget (access .texture) or null if WebGL2 3D RT is unavailable.
 */
export function bakeCloudNoise3D(renderer, size = 64) {
  if (!renderer?.capabilities?.isWebGL2 || typeof THREE.WebGL3DRenderTarget !== 'function') return null;
  let rt3d = null;
  try {
    rt3d = new THREE.WebGL3DRenderTarget(size, size, size, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      wrapR: THREE.RepeatWrapping,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    });
    rt3d.texture.wrapS = THREE.RepeatWrapping;
    rt3d.texture.wrapT = THREE.RepeatWrapping;
    rt3d.texture.wrapR = THREE.RepeatWrapping;
    rt3d.texture.minFilter = THREE.LinearFilter;
    rt3d.texture.magFilter = THREE.LinearFilter;
    rt3d.texture.generateMipmaps = false;

    const bakeMat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      uniforms: { uZ: { value: 0.5 / size } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform float uZ;
        varying vec2 vUv;
        float _h3t(vec3 i, float per, float sd){
          vec3 q = mod(floor(i), per);
          vec3 p3 = fract((q + vec3(sd * 1.37, sd * 2.13, sd * 0.79)) * 0.1031);
          p3 += dot(p3, p3.zyx + 31.32);
          return fract((p3.x + p3.y) * p3.z);
        }
        float _vnTile(vec3 uvw, float per, float sd){
          vec3 x = uvw * per;
          vec3 i = floor(x), f = fract(x);
          f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
          return mix(
            mix(mix(_h3t(i, per, sd), _h3t(i + vec3(1.0, 0.0, 0.0), per, sd), f.x),
                mix(_h3t(i + vec3(0.0, 1.0, 0.0), per, sd), _h3t(i + vec3(1.0, 1.0, 0.0), per, sd), f.x), f.y),
            mix(mix(_h3t(i + vec3(0.0, 0.0, 1.0), per, sd), _h3t(i + vec3(1.0, 0.0, 1.0), per, sd), f.x),
                mix(_h3t(i + vec3(0.0, 1.0, 1.0), per, sd), _h3t(i + vec3(1.0, 1.0, 1.0), per, sd), f.x), f.y),
            f.z
          );
        }
        void main(){
          vec3 uvw = vec3(vUv, uZ);
          float r = _vnTile(uvw, 8.0, 11.0);
          float g = _vnTile(uvw, 8.0, 29.0);
          float b = _vnTile(uvw, 8.0, 47.0);
          float b1 = abs(2.0 * _vnTile(uvw, 8.0, 71.0) - 1.0);
          float b2 = abs(2.0 * _vnTile(uvw, 16.0, 97.0) - 1.0);
          float a = clamp((0.44 * b1 + 0.11 * b2) / 0.55, 0.0, 1.0);
          gl_FragColor = vec4(r, g, b, a);
        }`
    });

    const bakeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const bakeGeo = new THREE.PlaneGeometry(2, 2);
    const bakeScene = new THREE.Scene();
    bakeScene.add(new THREE.Mesh(bakeGeo, bakeMat));

    const prevRT = renderer.getRenderTarget();
    const prevFace = renderer.getActiveCubeFace();
    const prevMip = renderer.getActiveMipmapLevel();
    const prevAC = renderer.autoClear;
    renderer.autoClear = false;
    for (let z = 0; z < size; z++) {
      bakeMat.uniforms.uZ.value = (z + 0.5) / size;
      renderer.setRenderTarget(rt3d, z);
      renderer.render(bakeScene, bakeCam);
    }
    renderer.setRenderTarget(prevRT, prevFace, prevMip);
    renderer.autoClear = prevAC;
    bakeGeo.dispose();
    bakeMat.dispose();
    return rt3d;
  } catch (err) {
    if (rt3d) rt3d.dispose();
    console.warn('bakeCloudNoise3D fallback to analytic _vn3:', err);
    return null;
  }
}
