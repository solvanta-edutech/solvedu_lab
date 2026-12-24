/**
 * The standard material's shader, doing the same sums for less. three.js builds every lit material from
 * the chunks patched here, before the first draw, so all of them gain; the picture stays as it was.
 *
 *  - Light from all round, and reflections in surfaces that are not shiny, come from a small stack of
 *    blurred maps: one look each, where three.js takes two and works out which cube face to read.
 *  - The soft shadow filter is four looks compared and blended by the graphics chip, not seventeen by hand.
 *  - A lamp that is off (the burner's glow, most of the time) is not worked out for every pixel, and a
 *    surface turned away from the key light asks neither the light nor its shadow.
 *
 * If a new three.js words a chunk differently, that patch is left out and the console says so.
 */
import * as THREE from "three";

type Chunk = "normal_pars_vertex" | "normal_vertex" | "common" | "colorspace_pars_fragment" | "lights_fragment_maps" | "lights_fragment_begin" | "shadowmap_pars_fragment" | "cube_uv_reflection_fragment" | "envmap_physical_pars_fragment";

function patch(chunk: Chunk, from: string, to: string) {
  const src = THREE.ShaderChunk[chunk];
  if (!src.includes(from)) {
    console.warn(`shading: ${chunk} has changed, left as it is`);
    return;
  }
  THREE.ShaderChunk[chunk] = src.replace(from, () => to);
}

/* ---------- the blurred maps ---------- */

/** Side of each blurred map (the whole sphere folded into a square). */
const FOLD = 64;
/** Blur levels, from three.js's level -2 (matt) to 4 (roughness 0.21), in quarter steps: too close to see one from the next. */
const STEPS = 4;
const LEVELS = 6 * STEPS + 1;
/**
 * The maps are kept in 8 bits a colour, which is quicker to read than the 16 of the environment map. Each is
 * scaled to the brightest thing in it (the ceiling panels get dimmer as they blur) and, but for the matt one,
 * kept as a square root so that dark places are not left in steps.
 */
const PEAK = "( 1.6 + 0.18 * level * level )";
/** Below this roughness a reflection is sharper than the stack holds, and is read from the full map. */
const ROUGH = 0.21;
/** From this roughness on, a surface that is not metal reflects nothing that has a shape. */
const MATT = 0.7;
/** The sharp map, for glass and polished metal: each half size (a mip level) is one blur level further on, from 8 down. */
const SHARP = 512;
const SHARP_PEAK = 9.5;

const num = (x: number) => x.toFixed(6);

/** Draws one blurred map: `level` of the environment, folded. Edge cells sit on the edge itself, so blending never crosses it. */
function folder(env: THREE.Texture) {
  const h = (env.image as { height: number }).height;
  const max = Math.log2(h) - 2;
  return new THREE.ShaderMaterial({
    defines: { ENVMAP_TYPE_CUBE_UV: "", CUBEUV_TEXEL_WIDTH: 1 / (3 * Math.max(2 ** max, 7 * 16)), CUBEUV_TEXEL_HEIGHT: 1 / h, CUBEUV_MAX_MIP: `${max}.0` },
    uniforms: { map: { value: env }, level: { value: 0 }, side: { value: 0 } },
    vertexShader: "void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }",
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform float level;
      uniform float side; // of a level of the sharp map (0: this is one of the blurred maps)
      #include <cube_uv_reflection_fragment>
      void main() {
        vec2 p = side > 0.0 ? ( gl_FragCoord.xy / side - 0.5 ) * ${num((2 * SHARP) / (SHARP - 1))} : ( gl_FragCoord.xy - 0.5 ) / ${FOLD - 1}.0 * 2.0 - 1.0;
        vec3 n = vec3( p.x, 1.0 - abs( p.x ) - abs( p.y ), p.y );
        float t = max( - n.y, 0.0 );
        n.x += n.x >= 0.0 ? - t : t;
        n.z += n.z >= 0.0 ? - t : t;
        n = normalize( n );
        if ( side > 0.0 ) {
          gl_FragColor = vec4( sqrt( bilinearCubeUV( map, n, level ) / ${num(SHARP_PEAK)} ), 1.0 );
          return;
        }
        vec3 c = mix( bilinearCubeUV( map, n, floor( level ) - 2.0 ), bilinearCubeUV( map, n, floor( level ) - 1.0 ), fract( level ) ) / ${PEAK};
        gl_FragColor = vec4( level > 0.0 ? sqrt( c ) : c, 1.0 );
      }`,
    depthTest: false,
    depthWrite: false,
  });
}


/** Where a direction (of any length) is on a blurred map. */
const FOLDED = `uniform mediump sampler2DArray labBlur[ 1 ];

	vec2 labFold( const in vec3 dir ) {
		vec3 n = dir / ( abs( dir.x ) + abs( dir.y ) + abs( dir.z ) );
		vec2 p = n.xz - ( step( 0.0, n.xz ) * 2.0 - 1.0 ) * min( n.y, 0.0 );
		return p * ${num((0.5 * (FOLD - 1)) / FOLD)} + 0.5;
	}`;
/** The light from all round changes so gently that the corners of a mesh are enough, where each has one normal and one side. */
const BY_CORNER = "defined( LAB_ROUGH ) && ! defined( FLAT_SHADED ) && ! defined( DOUBLE_SIDED ) && ! defined( FLIP_SIDED ) && ! defined( USE_NORMALMAP )";

/** Make the blurred maps and tell the shaders to use them. Call once, before anything lit is drawn. */
export function leanReflections(renderer: THREE.WebGLRenderer, env: THREE.Texture) {
  const mat = folder(env);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const cam = new THREE.Camera();
  const opts = { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false } as const;
  const stack = new THREE.WebGLArrayRenderTarget(FOLD, FOLD, LEVELS, opts);
  // (this kind of target makes its own texture and does not pass the options on to it)
  Object.assign(stack.texture, { type: opts.type, format: opts.format, magFilter: opts.magFilter, minFilter: opts.minFilter });
  const before = renderer.getRenderTarget();
  for (let i = 0; i < LEVELS; i++) {
    mat.uniforms.level.value = i / STEPS;
    renderer.setRenderTarget(stack, i);
    renderer.render(quad, cam);
  }
  const sharp = new THREE.WebGLRenderTarget(SHARP, SHARP, { ...opts, minFilter: THREE.LinearMipmapNearestFilter });
  const sizes = Array.from({ length: Math.log2(SHARP) + 1 }, (_, i) => SHARP >> i);
  // (three.js takes the number of levels to make from this list; they are drawn, not sent)
  sharp.texture.mipmaps = sizes.map((n) => ({ width: n, height: n })) as unknown as THREE.Texture["mipmaps"];
  sizes.forEach((n, i) => {
    mat.uniforms.level.value = Math.max(8 - i, -2);
    mat.uniforms.side.value = n;
    sharp.viewport.set(0, 0, n, n);
    renderer.setRenderTarget(sharp, 0, i);
    renderer.render(quad, cam);
  });
  renderer.setRenderTarget(before);
  mat.dispose();
  quad.geometry.dispose();

  // (three.js copies a material's uniforms: inside a list the texture itself is passed on, not a copy)
  for (const lib of [THREE.ShaderLib.standard, THREE.ShaderLib.physical]) Object.assign(lib.uniforms, { labBlur: { value: [stack.texture] }, labSharp: { value: [sharp.texture] } });

  patch(
    "envmap_physical_pars_fragment",
    "vec3 getIBLIrradiance( const in vec3 normal ) {",
    `${FOLDED}

	vec3 labReflection( const in vec3 dir, const in float roughness ) {
		// (the nearest level)
		float level = floor( ( 5.0 * ( 1.0 - roughness ) + 2.5 * max( 0.8 - roughness, 0.0 ) + 3.0263 * max( 0.4 - roughness, 0.0 ) ) * ${STEPS}.0 + 0.5 ) * ${num(1 / STEPS)};
		level = max( level, ${num(1 / STEPS)} );
		vec3 c = texture( labBlur[ 0 ], vec3( labFold( dir ), level * ${STEPS}.0 ) ).rgb;
		return c * c * ${PEAK};
	}

	uniform mediump sampler2D labSharp[ 1 ];

	vec3 labMirror( const in vec3 dir, const in float roughness ) {
		// three.js's own levels: 8 - 2 log2, then even steps from roughness 0.21 to 0.4
		float level = roughness < 0.21 ? 8.0 + 2.0 * log2( 1.16 * roughness ) : 4.0 + 10.526 * ( roughness - 0.21 );
		vec3 c = textureLod( labSharp[ 0 ], ( labFold( dir ) - 0.5 ) * ${num(((SHARP - 1) / SHARP) * (FOLD / (FOLD - 1)))} + 0.5, level ).rgb;
		return c * c * ${num(SHARP_PEAK)};
	}

	vec3 getIBLIrradiance( const in vec3 normal ) {`,
  );
  // (folding works for a direction of any length, so nothing is brought back to length 1 for it)
  patch("envmap_physical_pars_fragment", "vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );", "vec3 worldNormal = normal * mat3( viewMatrix );");
  patch(
    "envmap_physical_pars_fragment",
    "vec3 reflectVec = reflect( - viewDir, normal );",
    `#ifdef LAB_ROUGH
				vec3 lean = mix( reflect( - viewDir, normal ), normal, roughness * roughness );
				return labReflection( lean * mat3( viewMatrix ), roughness ) * envMapIntensity;
			#else
				vec3 lean = mix( reflect( - viewDir, normal ), normal, roughness * roughness );
				return labMirror( lean * mat3( viewMatrix ), roughness ) * envMapIntensity;
			#endif
			vec3 reflectVec = reflect( - viewDir, normal );`,
  );
  patch("envmap_physical_pars_fragment", "vec4 envMapColor = textureCubeUV( envMap, envMapRotation * worldNormal, 1.0 );", `#if ${BY_CORNER}
				vec3 envMapColor = vLabLight;
			#else
				vec3 envMapColor = texture( labBlur[ 0 ], vec3( labFold( worldNormal ), 0.0 ) ).rgb * 1.6;
			#endif`);
  patch("envmap_physical_pars_fragment", "return PI * envMapColor.rgb * envMapIntensity;", "return PI * envMapColor * envMapIntensity;");
  patch("envmap_physical_pars_fragment", "vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );", "vec3 envMapColor = textureCubeUV( envMap, reflectVec, roughness ).rgb;");
  patch("envmap_physical_pars_fragment", "return envMapColor.rgb * envMapIntensity;", "return envMapColor * envMapIntensity;");
  patch("normal_pars_vertex", "varying vec3 vNormal;", `varying vec3 vNormal;\n#if ${BY_CORNER}\n	varying vec3 vLabLight;\n	${FOLDED}\n#endif`);
  patch("normal_vertex", "vNormal = normalize( transformedNormal );", `vNormal = normalize( transformedNormal );\n#if ${BY_CORNER}\n	vLabLight = texture( labBlur[ 0 ], vec3( labFold( vNormal * mat3( viewMatrix ) ), 0.0 ) ).rgb * 1.6;\n#endif`);
  patch("envmap_physical_pars_fragment", "uniform mediump sampler2DArray labBlur[ 1 ];", `uniform mediump sampler2DArray labBlur[ 1 ];\n#if ${BY_CORNER}\n	varying vec3 vLabLight;\n#endif`);
  // Glass and clear liquid take their colour from the reflections alone (glass.ts): no light from all round.
  patch("lights_fragment_maps", "iblIrradiance += getIBLIrradiance( geometryNormal );", "#ifndef LAB_CLEAR\n			iblIrradiance += getIBLIrradiance( geometryNormal );\n		#endif");
  // Paint, paper and wall reflect a few hundredths of nearly the light that falls on them: one look does for both.
  patch(
    "lights_fragment_maps",
    "radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );",
    `#ifdef LAB_MATT
			radiance += iblIrradiance * RECIPROCAL_PI;
		#else
			radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
		#endif`,
  );
}

const floors = new WeakMap<THREE.Texture, number>();
/** The smoothest place in a roughness map, 0 to 1 (0 when its pixels cannot be read). */
function smoothest(t: THREE.Texture): number {
  let low = floors.get(t);
  if (low === undefined) {
    const px = (t.image as { data?: Uint8Array } | null)?.data;
    low = px ? 255 : 0;
    if (px) for (let i = 1; i < px.length; i += 4) if (px[i] < low) low = px[i];
    floors.set(t, (low /= 255));
  }
  return low;
}

/** Tell a material's shader what it can do without. `clear` is for glass and liquid as glass.ts draws them. */
export function lean(m: THREE.Material, clear: boolean) {
  const s = m as THREE.MeshStandardMaterial;
  if (!s.isMeshStandardMaterial || (s as THREE.MeshPhysicalMaterial).clearcoat || s.defines?.LAB_SEEN !== undefined) return;
  const rough = s.roughness * (s.roughnessMap ? smoothest(s.roughnessMap) : 1);
  const d: Record<string, string> = { LAB_SEEN: "" };
  if (rough >= ROUGH) d.LAB_ROUGH = "";
  if (rough >= MATT && s.metalness < 0.1 && !s.metalnessMap) d.LAB_MATT = "";
  if (s.transparent) d.LAB_NO_SHADE = ""; // see-through things take no shadow (shadowFlags)
  if (clear) d.LAB_CLEAR = "";
  s.defines = { ...s.defines, ...d };
  s.needsUpdate = true;
}

/* ---------- light and shadow ---------- */

/** A shadow map whose depths the graphics chip compares and blends itself. */
export function shadowDepth(renderer: THREE.WebGLRenderer, size: number): THREE.WebGLRenderTarget {
  const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
  depth.compareFunction = THREE.LessEqualCompare;
  depth.minFilter = depth.magFilter = THREE.LinearFilter;
  const t = new THREE.WebGLRenderTarget(size, size, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: depth });
  // three.js hands a light's map to the shaders as `map.texture`. Once the target is built, that is the depth.
  const colour = t.textures[0];
  Object.defineProperty(t, "texture", {
    get: () => ((renderer.properties.get(t) as { __webglFramebuffer?: unknown }).__webglFramebuffer ? depth : colour),
  });
  return t;
}

let done = false;

export function leanLights() {
  if (done) return;
  done = true;

  // The same two curves without powers: they are worked out for every pixel. (Within a quarter of one step of 255.)
  patch("common", "float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );", "float fresnel = pow2( pow2( 1.0 - dotVH ) ) * ( 1.0 - dotVH );");
  patch(
    "colorspace_pars_fragment",
    "return vec4( mix( pow( value.rgb, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 ), value.rgb * 12.92, vec3( lessThanEqual( value.rgb, vec3( 0.0031308 ) ) ) ), value.a );",
    `vec3 r2 = sqrt( max( value.rgb, 0.0 ) );
	vec3 r4 = sqrt( r2 );
	return vec4( mix( 0.662002687 * r2 + 0.68412206 * r4 - 0.323583601 * sqrt( r4 ) - 0.022541147 * value.rgb, value.rgb * 12.92, vec3( lessThanEqual( value.rgb, vec3( 0.0031308 ) ) ) ), value.a );`,
  );

  patch("lights_fragment_begin", "#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )", "#if defined( USE_SHADOWMAP ) && ! defined( LAB_NO_SHADE ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )");
  const direct = "RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );";
  patch(
    "lights_fragment_begin",
    "getPointLightInfo( pointLight, geometryPosition, directLight );",
    `if ( pointLight.color.r + pointLight.color.g + pointLight.color.b > 0.0 ) {
		getPointLightInfo( pointLight, geometryPosition, directLight );`,
  );
  patch("lights_fragment_begin", direct, `if ( directLight.visible ) ${direct}\n\t\t}`);

  // (a clear coat has its own normal, so it is always asked)
  patch(
    "lights_fragment_begin",
    "getDirectionalLightInfo( directionalLight, directLight );",
    `getDirectionalLightInfo( directionalLight, directLight );
		#ifndef USE_CLEARCOAT
		if ( dot( geometryNormal, directLight.direction ) > 0.0 )
		#endif
		{`,
  );
  const src = THREE.ShaderChunk.lights_fragment_begin;
  const at = src.indexOf(direct, src.indexOf("getDirectionalLightInfo"));
  THREE.ShaderChunk.lights_fragment_begin = `${src.slice(0, at + direct.length)}\n\t\t}${src.slice(at + direct.length)}`;

  // The soft filter is the average of 3 x 3 smoothed looks: 4 x 4 cells weighing 1-f, 1, 1, f each way.
  // Two looks each way, placed between two cells so that the chip's own blending gives those weights.
  // (Two looks in all would do on the bench, but leave saw teeth on upright faces.)
  patch("shadowmap_pars_fragment", "uniform sampler2D directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];", "uniform highp sampler2DShadow directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];");
  patch(
    "shadowmap_pars_fragment",
    "vec2 cubeToUV( vec3 v, float texelSizeY ) {",
    `float getShadow( highp sampler2DShadow shadowMap, vec2 size, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {

		vec3 at = shadowCoord.xyz / shadowCoord.w;
		at.z += shadowBias;
		// (put this way round, a model without normals, which has no true place here, counts as lit)
		if ( ! ( at.x >= 0.0 && at.x <= 1.0 && at.y >= 0.0 && at.y <= 1.0 && at.z <= 1.0 ) ) return 1.0;
		vec2 cell = at.xy * size;
		vec2 f = fract( cell );
		vec2 w0 = 2.0 - f;
		vec2 w1 = 1.0 + f;
		vec2 p0 = ( cell - f - 0.5 + 1.0 / w0 ) / size;
		vec2 p1 = ( cell - f + 1.5 + f / w1 ) / size;
		float lit = w0.y * ( w0.x * texture( shadowMap, vec3( p0, at.z ) ) + w1.x * texture( shadowMap, vec3( p1.x, p0.y, at.z ) ) )
			+ w1.y * ( w0.x * texture( shadowMap, vec3( p0.x, p1.y, at.z ) ) + w1.x * texture( shadowMap, vec3( p1, at.z ) ) );
		return mix( 1.0, lit / 9.0, shadowIntensity );

	}

	vec2 cubeToUV( vec3 v, float texelSizeY ) {`,
  );

  // One face and one place on it, looked up at one or two blur levels.
  patch(
    "cube_uv_reflection_fragment",
    "vec3 bilinearCubeUV( sampler2D envMap, vec3 direction, float mipInt ) {",
    `vec3 cubeUVLevel( sampler2D envMap, highp vec2 at, float face, float mipInt ) {

		float filterInt = max( cubeUV_minMipLevel - mipInt, 0.0 );
		mipInt = max( mipInt, cubeUV_minMipLevel );
		float faceSize = exp2( mipInt );
		highp vec2 uv = at * ( faceSize - 2.0 ) + 1.0;
		if ( face > 2.0 ) {
			uv.y += faceSize;
			face -= 3.0;
		}
		uv.x += face * faceSize + filterInt * 3.0 * cubeUV_minTileSize;
		uv.y += 4.0 * ( exp2( CUBEUV_MAX_MIP ) - faceSize );
		// (the map has one size only: level 0)
		return textureLod( envMap, uv * vec2( CUBEUV_TEXEL_WIDTH, CUBEUV_TEXEL_HEIGHT ), 0.0 ).rgb;

	}

	vec3 bilinearCubeUV( sampler2D envMap, vec3 direction, float mipInt ) {`,
  );
  patch(
    "cube_uv_reflection_fragment",
    "vec3 color0 = bilinearCubeUV( envMap, sampleDir, mipInt );",
    `float face = getFace( sampleDir );
		highp vec2 at = getUV( sampleDir, face );
		vec3 color0 = cubeUVLevel( envMap, at, face, mipInt );`,
  );
  patch("cube_uv_reflection_fragment", "vec3 color1 = bilinearCubeUV( envMap, sampleDir, mipInt + 1.0 );", "vec3 color1 = cubeUVLevel( envMap, at, face, mipInt + 1.0 );");
}
