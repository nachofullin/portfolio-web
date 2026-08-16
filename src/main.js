import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import './style.css';

gsap.registerPlugin(ScrollTrigger);

const DEBUG = new URLSearchParams(location.search).has('debug');

// 1. CREAR LA ESCENA, CÁMARA Y RENDERIZADOR
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
document.getElementById('app').appendChild(renderer.domElement);

// En modo debug dejamos control libre de cámara para acomodar el modelo.
// En producción la cámara la maneja el scroll (ver setupScrollCamera).
let controls = null;
if (DEBUG) {
  controls = new OrbitControls(camera, renderer.domElement);
}

// 2. CONFIGURAR LA ILUMINACIÓN
const pmremGenerator = new THREE.PMREMGenerator(renderer);
scene.environment = pmremGenerator.fromScene(new RoomEnvironment()).texture;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const lookTarget = new THREE.Vector3();
const timer = new THREE.Timer();
let crtMaterial = null;

// --- NUEVO: estado de la cámara animada por curva + inercia ---
let positionCurve = null;
let targetCurve = null;
const scrollState = { progress: 0 };
let renderedProgress = 0;
const CAMERA_SMOOTHING = 0.07; // más chico = más inercia/peso, más grande = más ágil

// Texto de carga
const loadStatus = document.createElement('div');
loadStatus.id = 'loadStatus';
document.body.appendChild(loadStatus);
loadStatus.textContent = 'CARGANDO MODELO... 0%';

// 3. CARGAR EL MODELO
const gltfLoader = new GLTFLoader();

gltfLoader.load('/models/old_jvc_tv.glb', async (gltf) => {
    const model = gltf.scene;
    scene.add(model);

    let screenMesh = null;
    model.traverse((child) => {
      if (child.isMesh && child.name === 'defaultMaterial_1') {
        screenMesh = child;
      }
    });

    if (screenMesh) {
      await document.fonts.load('32px "VT323"');

      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 384;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#001a0d';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Menú estilo TV/VCR de la época: texto pixelado a la izquierda,
      // con un triangulito indicando el ítem activo (ver referencia).
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';

      const marginX = 50;
      const textX = marginX + 26;

      // Línea 1: saludo (fuente más grande) + triángulo indicador (▶)
      const line1Y = 130;
      ctx.font = '34px "VT323"';
      ctx.fillStyle = '#1dbf2a';
      ctx.beginPath();
      ctx.moveTo(marginX, line1Y - 10);
      ctx.lineTo(marginX, line1Y + 10);
      ctx.lineTo(marginX + 14, line1Y);
      ctx.closePath();
      ctx.fill();
      ctx.fillText('HI THERE!', textX, line1Y);

      // Línea 2: nombre (fuente más chica)
      const line2Y = line1Y + 40;
      ctx.font = '40px "VT323"';
      ctx.fillText("I'M IGNACIO", textX, line2Y);

      // Bullet points tipo "software engineer"
      ctx.font = '34px "VT323"';
      ctx.fillStyle = '#6dfcff';
      const bullets = ['SOFTWARE ENGINEER', 'RETRO TECH LOVER'];
      let bulletY = line2Y + 46;
      bullets.forEach((bullet) => {
        ctx.fillText(`• ${bullet}`, textX, bulletY);
        bulletY += 30;
      });

      // Mensaje de bienvenida, abajo de todo
      ctx.font = '34px "VT323"';
      ctx.fillStyle = '#1dbf2a';
      ctx.fillText('WELCOME TO MY PORTFOLIO!', textX, 332);
      ctx.font = '34px "VT323"';
      ctx.fillStyle = '#6dfcff';
      ctx.fillText('SCROLL TO LEARN MORE ▼', textX, 358);

      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;

      crtMaterial = createCrtScreenMaterial(texture);
      screenMesh.material = crtMaterial;
    }

    loadStatus.textContent = DEBUG ? '¡MODELO CARGADO! (debug: orbit libre)' : '';

    if (!DEBUG) {
      setupScrollCamera(model, screenMesh);
    } else {
      // en debug, posición fija razonable para poder orbitar y medir
      camera.position.set(0, 1.5, 4);
      controls.target.set(0, 1, 0);
    }
  },
  (progress) => {
    if (progress.total) {
      const pct = Math.round((progress.loaded / progress.total) * 100);
      loadStatus.textContent = `CARGANDO MODELO... ${pct}%`;
    }
  },
  (error) => {
    console.error('Error al cargar:', error);
    loadStatus.textContent = 'ERROR AL CARGAR';
  }
);

// 4. MATERIAL DE PANTALLA CRT
// Shader custom: curvatura de vidrio, scanlines, aberración cromática leve,
// viñeta y ruido/parpadeo, para que la pantalla se vea como un CRT de verdad.
function createCrtScreenMaterial(texture) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTexture: { value: texture },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
uniform sampler2D uTexture;
uniform float uTime;
varying vec2 vUv;

float random(vec2 st) {
  return fract(sin(dot(st, vec2(12.9898, 78.233))) * 43758.5453123);
}

void main() {
  vec2 uv = vUv - 0.5;
  uv = vec2(-uv.y, uv.x);

  float distortion = dot(uv, uv) * 0.2;
  uv = uv * (1.0 + distortion) + 0.5;

  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  float aberration = 0.0025;
  float r = texture2D(uTexture, uv + vec2(aberration, 0.0)).r;
  float g = texture2D(uTexture, uv).g;
  float b = texture2D(uTexture, uv - vec2(aberration, 0.0)).b;
  vec3 color = vec3(r, g, b);

  // glow: la luz del texto se derrama sobre lo que tiene al lado,
  // así deja de verse como una capa separada del ruido de fondo
  float glowRadius = 0.004;
  vec3 glow = vec3(0.0);
  glow += texture2D(uTexture, uv + vec2(glowRadius, 0.0)).rgb;
  glow += texture2D(uTexture, uv - vec2(glowRadius, 0.0)).rgb;
  glow += texture2D(uTexture, uv + vec2(0.0, glowRadius)).rgb;
  glow += texture2D(uTexture, uv - vec2(0.0, glowRadius)).rgb;
  color += (glow * 0.25) * 0.35;

  // scanlines: líneas horizontales de escaneo
  float scanWave = sin(uv.y * 5000.0 - uTime * 3.0);
  color *= 0.9 + 0.1 * scanWave;
  color += max(scanWave, 0.0) * 0.01;

  // flicker: dos ondas lentas y suaves en vez de una rápida y marcada
  float flicker = 0.98
    + 0.008 * sin(uTime * 3.0)
    + 0.006 * sin(uTime * 7.3 + 1.7);
  color *= flicker;

  // ruido/grano, bajado de intensidad
  color += (random(uv * fract(uTime)) - 0.5) * 0.035;

  // viñeta
  color *= smoothstep(0.9, 0.3, length(uv - 0.5));

  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
    `,
  });
}

// 5. CÁMARA MANEJADA POR SCROLL
// 3 momentos: (0) pegada a la pantalla, de frente — (1) se aleja y gira a 45°,
// se ve la tele entera — (2) sigue bajando y el target baja más todavía,
// la tele "sube" y sale de cuadro, dejando lugar al contenido de abajo.
//
// CAMBIO: en vez de 2 tramos rectos animados directo por GSAP, ahora:
//   - Los 3 puntos forman UNA sola curva suave (CatmullRomCurve3), sin codos.
//   - GSAP ya no mueve x/y/z: mueve un solo número (scrollState.progress).
//   - La cámara real persigue ese número con inercia, en el loop de animate().
function setupScrollCamera(model, screenMesh) {
  const modelBox = new THREE.Box3().setFromObject(model);
  const modelCenter = modelBox.getCenter(new THREE.Vector3());
  const modelSize = modelBox.getSize(new THREE.Vector3());
  const maxSize = Math.max(modelSize.x, modelSize.y, modelSize.z);

  const screenCenter = modelCenter.clone();
  const screenSize = modelSize.clone();
  if (screenMesh) {
    const screenBox = new THREE.Box3().setFromObject(screenMesh);
    screenBox.getCenter(screenCenter);
    screenBox.getSize(screenSize);
  }

  const turnAngle = THREE.MathUtils.degToRad(35);

  // KF0: pegada a la pantalla, de frente.
  const kf0Distance = Math.max(screenSize.x, screenSize.y) * 1.8;
  const kf0Pos = screenCenter.clone().add(new THREE.Vector3(0, 0, kf0Distance));
  const kf0Target = screenCenter.clone();

  // KF1: se aleja, gira 45° y se ve la tele entera (shot de "reveal").
  const kf1Distance = maxSize * 2;
  const kf1Pos = modelCenter.clone().add(new THREE.Vector3(
    -Math.sin(turnAngle) * kf1Distance,
    0,
    Math.cos(turnAngle) * kf1Distance
  ));
  const kf1Target = modelCenter.clone();
  kf1Target.y -= modelSize.y * 0.3;

  // KF2: la cámara sigue bajando y el target baja más todavía -> la tele
  // sube y sale de cuadro por arriba.
  const kf2Distance = maxSize * 2.1;
  const kf2Pos = modelCenter.clone().add(new THREE.Vector3(
    -Math.sin(turnAngle) * kf2Distance,
    -modelSize.y * 1.6,
    Math.cos(turnAngle) * kf2Distance
  ));
  const kf2Target = modelCenter.clone().add(new THREE.Vector3(0, -modelSize.y * 2.4, 0));

  // una sola curva suave pasando por los 3 puntos (nada de tramos rectos)
  positionCurve = new THREE.CatmullRomCurve3([kf0Pos, kf1Pos, kf2Pos]);

  // el "hacia dónde mira" NO es su propia curva independiente: es la cámara
  // menos un offset (cámara -> target) que se interpola aparte. Así los dos
  // quedan atados al mismo parámetro t y no se desincronizan en el medio del
  // tramo (que es lo que pasaba antes, aun con los keyframes ya emparejados).
  const kf0Offset = kf0Pos.clone().sub(kf0Target);
  const kf1Offset = kf1Pos.clone().sub(kf1Target);
  const kf2Offset = kf2Pos.clone().sub(kf2Target);
  targetCurve = new THREE.CatmullRomCurve3([kf0Offset, kf1Offset, kf2Offset]);

  // posición inicial, antes de que el usuario scrollee
  camera.position.copy(positionCurve.getPointAt(0));
  lookTarget.copy(camera.position).sub(targetCurve.getPointAt(0));
  camera.lookAt(lookTarget);

  // GSAP solo mueve un número de 0 a 1, sin curva propia (el "feel" lo da
  // la inercia del loop de animate(), no un ease de GSAP)
  gsap.timeline({
    scrollTrigger: {
      trigger: '#hero',
      start: 'top top',
      end: 'bottom top',
      scrub: true,
    },
  }).to(scrollState, { progress: 1, ease: 'none' });
}

// 6. BUCLE DE ANIMACIÓN
function animate() {
  requestAnimationFrame(animate);

  if (positionCurve) {
    // la cámara real "persigue" al progreso real del scroll, con retraso
    renderedProgress += (scrollState.progress - renderedProgress) * CAMERA_SMOOTHING;
    const t = THREE.MathUtils.clamp(renderedProgress, 0, 1);

    camera.position.copy(positionCurve.getPointAt(t));
    lookTarget.copy(camera.position).sub(targetCurve.getPointAt(t));
    camera.lookAt(lookTarget);
  }

  timer.update();
  if (crtMaterial) crtMaterial.uniforms.uTime.value = timer.getElapsed();
  if (controls) controls.update();
  renderer.render(scene, camera);
}
animate();

// Ajustar la pantalla si cambias el tamaño de la ventana
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  ScrollTrigger.refresh();
});