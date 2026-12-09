
import * as THREE from 'three';
import './style.css';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
// 临时测试音频文件是否可以播放

// =================================
// 1. 创建场景与全局变量
// =================================

const scene = new THREE.Scene();

let camper = null;
let camperReady = false;
let environmentReady = false;

let driveStartTime = null;
let camperStartX = 0;
let camperEndX = 0;

const driveDuration = 5;
let sceneReady = false;
// =================================
// 房车结束驶离动画
// =================================

let endingDriveStartTime = null;
const endingDriveDuration = 5;

let endingDriveStartPositions = null;
let endingDriveCompleted = false;

const clock = new THREE.Clock();
// =================================
// MediaPipe 手势识别初始化
// =================================

let handLandmarker = null;
let video = null;
let lastVideoTime = -1;

async function initHandTracking() {
  try {
    const vision = await FilesetResolver.forVisionTasks(
      "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
    );

    handLandmarker = await HandLandmarker.createFromOptions(
      vision,
      {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
          delegate: "GPU"
        },
        runningMode: "VIDEO",
        numHands: 1
      }
    );

    video = document.createElement("video");
    video.autoplay = true;
    video.playsInline = true;

    const stream = await navigator.mediaDevices.getUserMedia({
      video: true
    });

    video.srcObject = stream;

    await video.play();

    console.log("摄像头启动成功！");
    console.log("MediaPipe 手部识别初始化成功！");
  } catch (error) {
    console.error("手势识别初始化失败：", error);
  }
}

initHandTracking();

let environmentTarget = null;

// =================================
// 2. 房车动画统一启动函数
// =================================

function tryStartDrive() {
  console.log('检查启动条件：', {
    camperReady,
    environmentReady,
    driveStartTime
  });

  if (
    camperReady &&
    environmentReady &&
    driveStartTime === null
  ) {
    driveStartTime = clock.getElapsedTime();

    // 房车开始驶入时，启动主线背景音乐
    console.log('房车驶入，主线音乐开始播放！');

    mainBackgroundAudio.currentTime = 0;
    mainBackgroundAudio.volume = 0;

    mainBackgroundAudio.play().then(() => {
      const startTime = performance.now();
      const fadeDuration = 3000;
      const targetVolume = 0.25;

      const fadeInTimer = setInterval(() => {
        const progress = Math.min(
          (performance.now() - startTime) / fadeDuration,
          1
        );

        mainBackgroundAudio.volume = targetVolume * progress;

        if (progress >= 1) {
          clearInterval(fadeInTimer);
        }
      }, 30);

    }).catch((error) => {
      console.log('主线背景音乐播放失败：', error);
    });

    console.log('房车驶入动画正式启动！');
  }
}

// =================================
// 3. 创建整体控制组
// =================================

const worldGroup = new THREE.Group();
scene.add(worldGroup);

const bubbleGroup = new THREE.Group();
scene.add(bubbleGroup);
bubbleGroup.visible = false;

// =================================
// 4. 创建正交相机
// =================================

const aspect = window.innerWidth / window.innerHeight;
const viewHeight = 5;

const camera = new THREE.OrthographicCamera(
  -viewHeight * aspect / 2,
  viewHeight * aspect / 2,
  viewHeight / 2,
  -viewHeight / 2,
  0.1,
  200
);

camera.position.set(0, 0, 6);
camera.lookAt(0, 0, 0);
scene.add(camera);

// 前景泡泡组：独立跟随摄像机
const foregroundBubbleGroup = new THREE.Group();
camera.add(foregroundBubbleGroup);
foregroundBubbleGroup.position.set(0, 0, -2);
foregroundBubbleGroup.visible = false;

// =================================
// 5. 创建渲染器
// =================================

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: false
});
// =================================
// 鼠标点击泡泡检测
// =================================

const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();

let clickableBubbles = [];

renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;

document.querySelector('#app').appendChild(renderer.domElement);
// =================================
// 泡泡破裂后的情绪文字显示层
// =================================

const messageOverlay = document.createElement('div');

Object.assign(messageOverlay.style, {
  position: 'fixed',
  inset: '0',
  zIndex: '100',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'center',
  alignItems: 'center',
  padding: '24px',
  boxSizing: 'border-box',

  background: 'rgba(5, 10, 16, 0.78)',

  opacity: '0',
  visibility: 'hidden',
  pointerEvents: 'none',

  transition: 'opacity 1.2s ease, visibility 1.2s ease',

  textAlign: 'center'
});

// 主标题
const messageTitle = document.createElement('div');

Object.assign(messageTitle.style, {
  color: '#FFFFFF',
  fontSize: 'clamp(28px, 4vw, 48px)',
  fontWeight: '400',
  letterSpacing: '1px',
  lineHeight: '1.5',
  fontFamily: 'inherit'
});

messageTitle.textContent = 'Go breathe some fresh air.';

// 辅助文字
const messageSubtitle = document.createElement('div');

Object.assign(messageSubtitle.style, {
  marginTop: '18px',
  color: 'rgba(255,255,255,0.72)',
  fontSize: '14px',
  letterSpacing: '2px',
  lineHeight: '1.8',
  fontFamily: 'inherit'
});

messageSubtitle.textContent =
  'Take a moment to slow down and feel the breeze.';

// 手势操作说明
const messageInstructions = document.createElement('div');

Object.assign(messageInstructions.style, {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: '18px',
  marginTop: '42px',
  color: '#ffffff',
  fontSize: '16px',
  lineHeight: '1.8',
  letterSpacing: '1px'
});

messageInstructions.innerHTML = `
  <div style="font-size:13px; letter-spacing:3px; opacity:0.65; margin-bottom:8px;">
    HOW TO INTERACT
  </div>

  <div>✋ &nbsp; OPEN YOUR PALM — Release the bubbles</div>

  <div>✊ &nbsp; MAKE A FIST — Pop a bubble</div>

  <div>☝️ &nbsp; POINT WITH YOUR INDEX FINGER — Choose the next bubble</div>
`;

messageOverlay.appendChild(messageTitle);
messageOverlay.appendChild(messageSubtitle);
messageOverlay.appendChild(messageInstructions);

document.body.appendChild(messageOverlay);
// =================================
// 泡泡对应的情绪文案
// =================================

const bubbleMessages = [
  {
    title: 'Go breathe some fresh air.',
    subtitle: 'Take a moment to slow down and feel the breeze.'
  },
  {
    title: 'Take a break.',
    subtitle: 'Let your mind wander.'
  },
  {
    title: 'Give yourself a little time.',
    subtitle: 'You deserve a moment just for yourself.'
  },
  {
    title: 'Treat yourself to something sweet.',
    subtitle: 'A little sweetness can brighten your day.'
  }
];

let bubbleMessageIndex = 0;
// 开场介绍显示期间，暂时锁定泡泡选择
let isIntroShowing = false;

// =================================
// 控制情绪文字的显示与隐藏
// =================================

let messageHideTimer = null;
let messageVisibilityTimer = null;

// =================================
// 播放泡泡对应的背景音乐
// =================================

// =================================
// 四颗泡泡对应的音乐
// =================================
// 主线背景音乐
const mainBackgroundAudio = new Audio('/audio/main-background.mp3.mp3');
mainBackgroundAudio.preload = 'auto';

mainBackgroundAudio.load();

console.log('主线音频检查：', {
  src: mainBackgroundAudio.src,
  readyState: mainBackgroundAudio.readyState,
  networkState: mainBackgroundAudio.networkState,
  error: mainBackgroundAudio.error
});
mainBackgroundAudio.addEventListener('loadedmetadata', () => {
  console.log('主线音乐加载成功，时长：', mainBackgroundAudio.duration);
});

mainBackgroundAudio.addEventListener('error', () => {
  console.log('主线音乐加载错误：', mainBackgroundAudio.error);
});

mainBackgroundAudio.addEventListener('canplay', () => {
  console.log('主线音乐已准备好播放！');
});
mainBackgroundAudio.loop = true;
// 用户首次点击网页时，解锁音频播放权限
window.addEventListener('pointerdown', function unlockAudio() {
  mainBackgroundAudio.muted = true;

  mainBackgroundAudio.play().then(() => {
    mainBackgroundAudio.pause();
    mainBackgroundAudio.currentTime = 0;
    mainBackgroundAudio.muted = false;

    console.log('主线音乐播放权限已解锁！');
  }).catch((error) => {
    mainBackgroundAudio.muted = false;
    console.log('音频解锁失败：', error);
  });

  window.removeEventListener('pointerdown', unlockAudio);
});
const bubbleAudios = [
  new Audio('/audio/fresh-air.mp3.wav'),
  new Audio('/audio/take-a-break.mp3.mp3'),
  new Audio('/audio/little-time.mp3.mp3'),
  new Audio('/audio/something-sweet.mp3.mp3')
];

bubbleAudios.forEach((audio) => {
  audio.loop = false;
  audio.volume = 0;
});

let currentBubbleAudio = null;
let audioFadeTimer = null;

function playBubbleAudio(index) {
  const nextAudio = bubbleAudios[index];

  if (!nextAudio) return;

  clearInterval(audioFadeTimer);

  if (currentBubbleAudio) {
    currentBubbleAudio.pause();
    currentBubbleAudio.currentTime = 0;
    currentBubbleAudio.volume = 0;
  }

  currentBubbleAudio = nextAudio;
  currentBubbleAudio.currentTime = 0;
  currentBubbleAudio.volume = 0;

  currentBubbleAudio.play().then(() => {
const targetVolume = 0.35;
const fadeDuration = 1200;
const fadeStartTime = performance.now();

audioFadeTimer = setInterval(() => {
  if (currentBubbleAudio !== nextAudio) {
    clearInterval(audioFadeTimer);
    return;
  }

  const progress = Math.min(
    (performance.now() - fadeStartTime) / fadeDuration,
    1
  );

  nextAudio.volume = targetVolume * progress;

  if (progress >= 1) {
    clearInterval(audioFadeTimer);
  }
}, 30);

  }).catch((error) => {
    console.log('音乐播放失败：', error);
  });
}

// =================================
// 背景音乐淡出
// =================================

function fadeOutBubbleAudio(duration = 1200) {
  if (!currentBubbleAudio) return;

  clearInterval(audioFadeTimer);

  const audio = currentBubbleAudio;
  const startVolume = audio.volume;
  const startTime = performance.now();

  audioFadeTimer = setInterval(() => {
    const progress = Math.min(
      (performance.now() - startTime) / duration,
      1
    );

    audio.volume = startVolume * (1 - progress);

    if (progress >= 1) {
      clearInterval(audioFadeTimer);

      audio.pause();
      audio.currentTime = 0;
      audio.volume = 0;

      if (currentBubbleAudio === audio) {
        currentBubbleAudio = null;
      }
    }
  }, 50);
}

function showBubbleMessage(title, subtitle, duration = 4500) {
  // 如果上一段音乐还在播放，先停止
if (currentBubbleAudio) {
  clearInterval(audioFadeTimer);
  currentBubbleAudio.pause();
  currentBubbleAudio.currentTime = 0;
  currentBubbleAudio.volume = 0;
  currentBubbleAudio = null;
}

  console.log('文字显示函数已触发！');

  // 清除上一次的计时器
  clearTimeout(messageHideTimer);
  clearTimeout(messageVisibilityTimer);

  // 更新文字内容
  messageTitle.textContent = title;
  messageSubtitle.textContent = subtitle;

  // 显示文字层
  messageOverlay.style.visibility = 'visible';

  // 下一帧开始淡入
  requestAnimationFrame(() => {
    messageOverlay.style.opacity = '1';
  });

  // 停留 4.5 秒后开始淡出
 messageHideTimer = setTimeout(() => {
  // 文字开始淡出时，音乐同步淡出
  fadeOutBubbleAudio(1200);

  messageOverlay.style.opacity = '0';

  messageVisibilityTimer = setTimeout(() => {
    messageOverlay.style.visibility = 'hidden';
  }, 1200);

}, duration);
  
}

// =================================
// 6. 创建渐变天空（EXR 加载前的备用背景）
// =================================

const skyCanvas = document.createElement('canvas');
skyCanvas.width = 2048;
skyCanvas.height = 1024;

const skyCtx = skyCanvas.getContext('2d');

const skyGradient = skyCtx.createLinearGradient(
  0, 0, 0, 1024
);

skyGradient.addColorStop(0, '#b9cfe0');
skyGradient.addColorStop(0.42, '#d7e0e5');
skyGradient.addColorStop(0.7, '#b9c7d2');
skyGradient.addColorStop(1, '#8297ad');

skyCtx.fillStyle = skyGradient;
skyCtx.fillRect(0, 0, 2048, 1024);

// 下方云雾
skyCtx.save();
skyCtx.filter = 'blur(65px)';

const mist = skyCtx.createLinearGradient(
  0, 500, 0, 1024
);

mist.addColorStop(0, 'rgba(255,255,255,0)');
mist.addColorStop(0.45, 'rgba(235,242,246,0.3)');
mist.addColorStop(1, 'rgba(220,231,239,0.65)');

skyCtx.fillStyle = mist;
skyCtx.fillRect(0, 500, 2048, 524);

skyCtx.restore();

// 绘制多层柔软云朵
for (let i = 0; i < 18; i++) {
  const x = Math.random() * 2048;
  const y = 180 + Math.random() * 520;
  const width = 100 + Math.random() * 260;
  const height = 25 + Math.random() * 65;

  const cloudGradient = skyCtx.createRadialGradient(
    x, y, 5,
    x, y, width
  );

  cloudGradient.addColorStop(
    0,
    'rgba(255,255,255,0.38)'
  );

  cloudGradient.addColorStop(
    1,
    'rgba(255,255,255,0)'
  );

  skyCtx.fillStyle = cloudGradient;

  skyCtx.save();
  skyCtx.translate(x, y);
  skyCtx.scale(1, height / width);
  skyCtx.beginPath();
  skyCtx.arc(0, 0, width, 0, Math.PI * 2);
  skyCtx.fill();
  skyCtx.restore();
}

const skyTexture = new THREE.CanvasTexture(skyCanvas);
skyTexture.colorSpace = THREE.SRGBColorSpace;

scene.background = skyTexture;

// =================================
// 7. 加载 EXR 天空环境
// =================================

const pmremGenerator = new THREE.PMREMGenerator(renderer);
const exrLoader = new EXRLoader();

exrLoader.load(
  '/hdri/wasteland_clouds_puresky_1k.exr',

  (texture) => {
    // EXR 全景环境贴图
    texture.mapping = THREE.EquirectangularReflectionMapping;

// 为天空球单独创建全景贴图副本
const skySphereTexture = texture.clone();

skySphereTexture.mapping = THREE.UVMapping;
skySphereTexture.colorSpace = THREE.LinearSRGBColorSpace;
skySphereTexture.needsUpdate = true;

    // 创建独立天空球
    const skyGeometry = new THREE.SphereGeometry(
      80,
      64,
      64
    );

   const skyMaterial = new THREE.MeshBasicMaterial({
  color: 0x4f9ed8,
  side: THREE.BackSide,
  toneMapped: false
});

    // 生成玻璃泡泡需要的环境反射
    environmentTarget =
      pmremGenerator.fromEquirectangular(texture);

    scene.environment = environmentTarget.texture;

    // 释放 PMREM 生成器
    pmremGenerator.dispose();

    environmentReady = true;

    console.log('天空 EXR 加载成功！');
    console.log('相机类型：', camera.type);

    // 检查两个资源是否都已加载
    tryStartDrive();
  },

  undefined,

  (error) => {
    console.error('天空 EXR 加载失败：', error);
  }
);

// =================================
// 8. 加载房车 GLB 模型
// =================================

const loader = new GLTFLoader();

loader.load(
  '/model/camper-van.glb',

  (gltf) => {
    camper = gltf.scene;

    console.log('模型自带动画：', gltf.animations);
    console.log('模型动画数量：', gltf.animations.length);

    camper.traverse((child) => {
      if (child.isMesh) {
        console.log(
          '模型部件：',
          child.name,
          '旋转：',
          child.rotation.x.toFixed(3),
          child.rotation.y.toFixed(3),
          child.rotation.z.toFixed(3)
        );
      }
    });

    // 自动计算模型原始尺寸
    const box = new THREE.Box3().setFromObject(camper);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());

    // 将模型最大边缩放到约 3 个场景单位
    const maxDimension = Math.max(
      size.x,
      size.y,
      size.z
    );

    const scale = 3 / maxDimension;
    camper.scale.setScalar(scale);

    // 将模型中心移动到场景原点
    camper.position.set(
      -center.x * scale,
      -center.y * scale,
      -center.z * scale
    );

    // 保留目前确认正确的模型朝向
    camper.rotation.y = Math.PI / 4;

    // 记录最终停留位置
    camperEndX = camper.position.x;

    // 从画面左侧驶入
    camperStartX = camperEndX - 10;
    camper.position.x = camperStartX;
    // 泡泡初始位置跟随房车
bubbleGroup.position.x = camperStartX;
bubbleGroup.scale.setScalar(1);


    // 加入整体控制组
    worldGroup.add(camper);

    console.log('房车初始 X 坐标：', camper.position.x.toFixed(2));
    console.log('房车起点：', camperStartX);
    console.log('房车终点：', camperEndX);
    console.log('模型原始尺寸：', size);
    console.log('模型缩放比例：', scale);

    // 标记模型加载完成
    camperReady = true;

    // 检查两个资源是否都已加载
    tryStartDrive();

    console.log('房车加载成功！');
  },

  (progress) => {
    if (progress.total > 0) {
      console.log(
        '房车加载进度：',
        (
          progress.loaded / progress.total * 100
        ).toFixed(1) + '%'
      );
    }
  },

  (error) => {
    console.error('房车模型加载失败：', error);
  }
);

// =================================
// 9. 添加灯光
// =================================

const ambientLight = new THREE.AmbientLight(
  0xffffff,
  1.5
);

scene.add(ambientLight);

const directionalLight = new THREE.DirectionalLight(
  0xffffff,
  3
);

directionalLight.position.set(-3, 5, 5);
scene.add(directionalLight);

// =================================
// 10. 创建粉色玻璃材质
// =================================

const glassMaterial = new THREE.MeshPhysicalMaterial({
  color: 0xffa6cf,

  transmission: 0.92,

  roughness: 0.1,

  ior: 1.4,

  thickness: 1.5,

  metalness: 0,

  envMapIntensity: 1,

  attenuationColor: new THREE.Color(0xffc1df),

  attenuationDistance: 2.5,

  clearcoat: 1,

  clearcoatRoughness: 0.08
});

// 中央大泡泡专属材质
const centerBubbleMaterial = glassMaterial.clone();
// 前景测试泡泡
const foregroundSphere = new THREE.Mesh(
  new THREE.SphereGeometry(1, 48, 48),
   centerBubbleMaterial
);

foregroundSphere.scale.setScalar(1.3);
foregroundSphere.position.set(0, 0, -3);

foregroundBubbleGroup.add(foregroundSphere);
// 前景第二颗泡泡
const foregroundSphere2 = new THREE.Mesh(
  new THREE.SphereGeometry(1, 48, 48),
  glassMaterial
);

foregroundSphere2.scale.setScalar(0.45);
foregroundSphere2.position.set(-2.0, 1.2, -3.2);

foregroundBubbleGroup.add(foregroundSphere2);
// 前景第三颗泡泡
const foregroundSphere3 = new THREE.Mesh(
  new THREE.SphereGeometry(1, 48, 48),
  glassMaterial
);

foregroundSphere3.scale.setScalar(0.35);
foregroundSphere3.position.set(2.2, -1.1, -3.3);

foregroundBubbleGroup.add(foregroundSphere3);
// 前景第四颗泡泡
const foregroundSphere4 = new THREE.Mesh(
  new THREE.SphereGeometry(1, 48, 48),
  glassMaterial
);

foregroundSphere4.scale.setScalar(0.28);
foregroundSphere4.position.set(-2.3, -1.3, -3.4);

foregroundBubbleGroup.add(foregroundSphere4);
// 前景第五颗泡泡
const foregroundSphere5 = new THREE.Mesh(
  new THREE.SphereGeometry(1, 48, 48),
  glassMaterial
);

foregroundSphere5.scale.setScalar(0.4);
foregroundSphere5.position.set(2.1, 1.3, -3.5);

foregroundBubbleGroup.add(foregroundSphere5);
// =================================
// =================================
// 前景泡泡群：批量生成
// =================================

const foregroundExtraBubbles = [];

const foregroundBubbleConfigs = [
  // 左侧：大小错落
  { x: -5.5, y: 1.7, z: -2.5, size: 0.55, color: 0xffa6cf },
  { x: -4.2, y: -0.8, z: -2.6, size: 0.48, color: 0xffc1df },
  { x: -2.8, y: 2.0, z: -2.7, size: 0.42, color: 0xe8c5ff },

  // 右侧：不规则分布
  { x: 5.3, y: 0.8, z: -2.5, size: 0.30, color: 0xffd5e8 },
  { x: 3.8, y: -1.7, z: -3.3, size: 0.32, color: 0xdccaff },
  { x: 2.8, y: 2.0, z: -3.2, size: 0.28, color: 0xffb9d8 },
  { x: 5.8, y: -1.8, z: -3.5, size: 0.25, color: 0xffd9e9 },

  // 上方：小泡泡点缀
  { x: -1.5, y: 2.2, z: -4.1, size: 0.14, color: 0xffe6f2 },
  { x: 1.8, y: 2.1, z: -4.0, size: 0.16, color: 0xe9ddff },
  { x: 4.5, y: 2.2, z: -4.2, size: 0.12, color: 0xffffff },

  // 下方：疏密交错
  { x: -5.7, y: -2.0, z: -4.1, size: 0.18, color: 0xffd9e9 },
  { x: 0.5, y: -2.1, z: -3.8, size: 0.13, color: 0xffffff }
];

const foregroundExtraGeometry =
  new THREE.SphereGeometry(1, 48, 48);

foregroundBubbleConfigs.forEach((config, index) => {
  const material = glassMaterial.clone();

  material.color.setHex(config.color);

  const sphere = new THREE.Mesh(
    foregroundExtraGeometry,
    material
  );

  sphere.position.set(
    config.x,
    config.y,
    config.z
  );

  sphere.scale.setScalar(config.size * 1.4);

  foregroundBubbleGroup.add(sphere);

  foregroundExtraBubbles.push({
    mesh: sphere,
    baseY: config.y,
    amplitude: 0.05 + (index % 3) * 0.025,
    speed: 0.6 + (index % 4) * 0.18,
    phase: index * 0.9
  });
});
// 保存前景泡泡最终尺寸，并暂时缩小到远景尺寸
const foregroundFinalScales = [
  foregroundSphere,
  foregroundSphere2,
  foregroundSphere3,
  foregroundSphere4,
  foregroundSphere5,
  ...foregroundExtraBubbles.map(item => item.mesh)
].map(mesh => mesh.scale.clone());

const foregroundInitialScaleFactor = 0.38;

[
  foregroundSphere,
  foregroundSphere2,
  foregroundSphere3,
  foregroundSphere4,
  foregroundSphere5,
  ...foregroundExtraBubbles.map(item => item.mesh)
].forEach(mesh => {
  mesh.scale.multiplyScalar(foregroundInitialScaleFactor);
});
// =================================
// 前景泡泡：记录初始位置
// =================================
const foregroundBubbleOriginalPositions = [
  foregroundSphere,
  foregroundSphere2,
  foregroundSphere3,
  foregroundSphere4,
  foregroundSphere5,
  ...foregroundExtraBubbles.map(item => item.mesh)
].map(mesh => ({
  mesh,

  // 保存完整初始位置
  originalPosition: mesh.position.clone(),

  // 暂时保留原来的 Z 坐标记录
  originalZ: mesh.position.z,

  // 保存原始大小
  originalScale: mesh.scale.clone()
}));
// 周围泡泡使用独立材质，避免透明度互相影响
foregroundBubbleOriginalPositions.forEach((bubble) => {
  if (bubble.mesh === foregroundSphere) return;

  bubble.mesh.material = bubble.mesh.material.clone();
  bubble.mesh.material.transparent = true;
  bubble.mesh.material.depthWrite = false;
  bubble.mesh.material.opacity = 1;
});
// =================================
// 设置可点击的周围泡泡
// =================================

clickableBubbles = foregroundBubbleOriginalPositions
  .filter(bubble => bubble.mesh !== foregroundSphere)
  .map(bubble => bubble.mesh);
  // =================================
// 鼠标点击选择泡泡
// =================================

renderer.domElement.addEventListener('pointerdown', (event) => {

  // 只有破裂结束后，才能选择下一颗泡泡
  if (interactionState !== InteractionState.SELECT) {
    return;
  }

  const rect = renderer.domElement.getBoundingClientRect();

  // 转换鼠标坐标
  mouse.x = (
    (event.clientX - rect.left) / rect.width
  ) * 2 - 1;

  mouse.y = -(
    (event.clientY - rect.top) / rect.height
  ) * 2 + 1;

  // 发射射线
  raycaster.setFromCamera(mouse, camera);

  // 检测可点击泡泡
  const availableBubbles = clickableBubbles.filter(mesh => {
    return (
      mesh.visible &&
      mesh.material.opacity > 0.1
    );
  });

  const intersects = raycaster.intersectObjects(
    availableBubbles,
    false
  );

  if (intersects.length > 0) {
    selectedBubble = intersects[0].object;

    console.log('选中了下一颗泡泡！', selectedBubble);
  }
});
// =================================
// 前景泡泡：向前移动的动画状态
// =================================

let foregroundAdvanceStartTime = null;
let foregroundLoopStartTimes = [];
// =================================
// 泡泡交互状态管理
// =================================

const InteractionState = {
  INTRO: 'intro',
  FLOW: 'flow',
  FOCUSED: 'focused',
  BURST: 'burst',
  SELECT: 'select',
  TRANSITION: 'transition'
};

// 当前交互状态
let interactionState = InteractionState.INTRO;

// 当前位于画面中央的泡泡
let currentMainBubble = foregroundSphere;

// 当前选中的下一个泡泡
let selectedBubble = null;
// 当前食指正在瞄准的泡泡
let hoveredBubble = null;
// 记录泡泡原始尺寸，避免高亮结束后尺寸丢失
let hoveredBubbleOriginalScale = null;
// 防止同一次食指伸出连续触发
let pointingSelectionLocked = false;

// =================================
// 手势指向位置
// =================================

let handPointer = new THREE.Vector2(0, 0);

// 当前食指是否处于伸出状态
let isPointing = false;
// 食指识别稳定计数
let pointingFrames = 0;
let notPointingFrames = 0;

// 是否正在执行泡泡破裂动画
let isBursting = false;
// =================================
// 结束动画状态
// =================================

let isEnding = false;
let allBubblesCompleted = false;

const burstCompletedBubbles = new Set();
let endingStartTime = null;
let waveFrames = 0;
let lastWaveX = null;
let waveDirectionChanges = 0;
let lastWaveDirection = 0;
// 结束动画：泡泡重新聚拢
let endingGatherStartTime = null;
let endingGatherStartPositions = [];
const endingGatherDuration = 3.5;
let endingGatherCompleted = false;
// =================================
// 结束动画：泡泡向房车周围聚拢
// =================================


function startEndingGather(time) {
  endingGatherStartTime = time;
  endingGatherCompleted = false;
  endingGatherStartPositions = [];

  foregroundBubbleOriginalPositions.forEach((bubble, index) => {
    if (!bubble.targetPosition) {
      console.error('泡泡缺少原始目标位置：', index);
      return;
    }

    endingGatherStartPositions.push({
      mesh: bubble.mesh,
      startPosition: bubble.mesh.position.clone(),
      startScale: bubble.mesh.scale.clone(),
      startOpacity: bubble.mesh.material.opacity,

      // 恢复到交互前的最终布局
      targetPosition: bubble.targetPosition.clone(),
      targetScale: bubble.originalScale.clone()
    });

    // 让已经破裂的泡泡重新出现
    bubble.mesh.visible = true;
    bubble.mesh.material.transparent = true;
    bubble.mesh.material.depthWrite = false;
  });

  console.log('泡泡开始恢复初始布局！');
}
// 更新泡泡聚拢动画
function updateEndingGather(time) {
  if (endingGatherStartTime === null) return;

  const progress = THREE.MathUtils.clamp(
    (time - endingGatherStartTime) / endingGatherDuration,
    0,
    1
  );

  // 平滑动画
  const eased = progress * progress * (3 - 2 * progress);

  // 逐颗恢复泡泡的位置、大小和透明度
  endingGatherStartPositions.forEach((bubble) => {
    bubble.mesh.position.lerpVectors(
      bubble.startPosition,
      bubble.targetPosition,
      eased
    );

    bubble.mesh.scale.lerpVectors(
      bubble.startScale,
      bubble.targetScale,
      eased
    );

    bubble.mesh.material.opacity = THREE.MathUtils.lerp(
      bubble.startOpacity,
      1,
      eased
    );
  });

  // 聚拢动画完成
  if (progress >= 1) {
    endingGatherCompleted = true;

    // 记录房车和两组泡泡的当前位置
    endingDriveStartPositions = {
      worldPosition: worldGroup.position.clone(),
      worldScale: worldGroup.scale.clone(),

      bubblePosition: bubbleGroup.position.clone(),
      bubbleScale: bubbleGroup.scale.clone(),

      foregroundPosition: foregroundBubbleGroup.position.clone(),
      foregroundScale: foregroundBubbleGroup.scale.clone()
    };

    console.log('泡泡恢复布局完成！');
    console.log('房车驶离起始位置已记录！');
  }
}


// 房车结束驶离动画：启动
function startEndingDrive(time) {
  if (!endingDriveStartPositions) {
    console.error('驶离失败：没有记录聚拢结束位置！');
    return;
  }

  endingDriveStartTime = time;
  endingDriveCompleted = false;

  console.log('房车驶离动画开始！');
}

// 房车结束驶离动画：更新
function updateEndingDrive(time) {
  if (
    !endingDriveStartPositions ||
    endingDriveStartTime === null
  ) {
    return;
  }

  // 驶离动画持续 5 秒
  const duration = endingDriveDuration

  const progress = Math.min(
    (time - endingDriveStartTime) / duration,
    1
  );
  console.log('真正的驶离动画进度：', progress);

  // 平滑减速
  const eased = progress * progress * (3 - 2 * progress);

  // 向右上方驶离
  // 房车沿驶入路线的反方向驶离
const moveX = 15 * eased;
const moveY = 0;

// 保持原始大小，不再缩小
const scaleFactor = 1;

  const start = endingDriveStartPositions;

  // 房车所在的世界组
  worldGroup.position.set(
    start.worldPosition.x + moveX,
    start.worldPosition.y + moveY,
    start.worldPosition.z
  );

  worldGroup.scale.copy(start.worldScale).multiplyScalar(scaleFactor);

  // 后景泡泡组
  bubbleGroup.position.set(
    start.bubblePosition.x + moveX,
    start.bubblePosition.y + moveY,
    start.bubblePosition.z
  );

  bubbleGroup.scale.copy(start.bubbleScale).multiplyScalar(scaleFactor);

  // 前景泡泡组
  foregroundBubbleGroup.position.set(
    start.foregroundPosition.x + moveX,
    start.foregroundPosition.y + moveY,
    start.foregroundPosition.z
  );

  foregroundBubbleGroup.scale
    .copy(start.foregroundScale)
    .multiplyScalar(scaleFactor);

  // 驶离动画完成
  if (progress >= 1) {
    endingDriveCompleted = true;
    console.log('房车与泡泡群驶离完成！');
  }
}

// =================================
// 泡泡破裂粒子
// =================================

let burstParticles = [];
let burstStartTime = null;
// 破裂动画结束，允许选择下一颗泡泡

const burstDuration = 2.8;

// 是否正在切换中央泡泡
let isTransitioning = false;
// =================================
// 泡泡自动转场动画参数
// =================================

let transitionStartTime = null;

let transitionStartPosition = new THREE.Vector3();
let transitionStartScale = new THREE.Vector3();

const transitionDuration = 1.2;

// 新泡泡最终停留在画面中央的位置
const transitionTargetPosition = new THREE.Vector3(
  0, 0, -1.2
);

// 按照泡泡原始深度排序：远处先动，近处后动
const foregroundBubbleSequence = [
  ...foregroundBubbleOriginalPositions
].sort((a, b) => {
  return a.originalPosition.z - b.originalPosition.z;
});
// =================================
// 前景泡泡：运动参数
// =================================

 foregroundBubbleSequence.forEach((bubble, index) => {
  if (
    !bubble.originalPosition ||
    !bubble.originalScale ||
    !bubble.mesh
  ) {
    console.error('前景泡泡基础数据缺失：', {
      index,
      mesh: bubble.mesh,
      originalPosition: bubble.originalPosition,
      originalScale: bubble.originalScale
    });
    return;
  }
  // 已选中的泡泡，以及当前中央泡泡，不再参与前景推进
if (
  bubble.mesh === selectedBubble ||
  (
    bubble.mesh === currentMainBubble &&
    interactionState !== InteractionState.FLOW &&
    interactionState !== InteractionState.INTRO
  )
) {
  return;
}
      // 转场中的泡泡交由转场动画独立控制
// 转场中和已经成为中央主泡泡的对象
// 不再参与周围泡泡的循环推进
if (
  bubble.mesh === selectedBubble ||
  (
    bubble.mesh === currentMainBubble &&
    interactionState !== InteractionState.FLOW &&
    interactionState !== InteractionState.INTRO
  )
) {
  return;
}
  bubble.delay = index * 0.4;
  bubble.moveDistance = 0.45;

  bubble.scaleMultiplier =
    bubble.originalScale.x >= 1.0 ? 1.2 :
    bubble.originalScale.x >= 0.4 ? 1.12 :
    1.06;
});
// =================================
// 前景泡泡：最终停留位置
// =================================

const foregroundTargetPositions = [
  // 最大泡泡：画面正中央
  { x: 0, y: 0, z: -1.2 },

  // 中型泡泡：围绕中央
  { x: -2.0, y: 0.9, z: 0.0 },
  { x: 2.0, y: 0.9, z: 0.0 },
  { x: -2.0, y: -1.0, z: 0.0 },
  { x: 2.0, y: -1.0, z: 0.0 },

  // 其余小泡泡：填充上下和两侧
  { x: -3.4, y: 1.8, z: -0.5 },
  { x: -4.5, y: 0.2, z: -0.8 },
  { x: -3.5, y: -1.8, z: -0.6 },
  { x: 3.5, y: 1.8, z: -0.5 },
  { x: 4.5, y: 0.2, z: -0.8 },
  { x: 3.5, y: -1.8, z: -0.6 },
  { x: -1.2, y: 2.1, z: -1.0 },
  { x: 1.2, y: 2.1, z: -1.0 },
  { x: 0, y: -2.1, z: -1.0 },
  { x: -2.2, y: 2.2, z: -1.2 },
  { x: 2.2, y: -2.2, z: -1.2 },
  { x: 0.8, y: -2.2, z: -1.2 }
];
// 将最终位置分配给对应的泡泡
foregroundBubbleOriginalPositions.forEach((bubble, index) => {
  const target = foregroundTargetPositions[index];

  // 中央大泡泡保持正中，其他泡泡轻微漂移
  const driftX = index === 0
    ? 0
    : Math.sin(index * 1.7) * 0.18;

  const driftY = index === 0
    ? 0
    : Math.cos(index * 1.3) * 0.12;

  bubble.targetPosition = new THREE.Vector3(
    bubble.originalPosition.x + driftX,
    bubble.originalPosition.y + driftY,
    target.z
    
  );
});
console.log(
  '目标位置赋值检查：',
  foregroundBubbleOriginalPositions.map((bubble, index) => ({
    index,
    targetPosition: bubble.targetPosition,
    hasTarget: !!bubble.targetPosition
  }))
);

function updateForegroundAdvance(time) {
  
  if (foregroundAdvanceStartTime === null) return;

  foregroundBubbleSequence.forEach((bubble, index) => {
    const originalIndex = foregroundBubbleOriginalPositions.indexOf(bubble);

if (originalIndex === -1 || !bubble.targetPosition) {
  console.error('泡泡对象对应关系异常：', {
    sequenceIndex: index,
    originalIndex,
    mesh: bubble.mesh,
    targetPosition: bubble.targetPosition,
    originalArrayLength: foregroundBubbleOriginalPositions.length,
    sequenceLength: foregroundBubbleSequence.length
  });
  return;
}

    // 通过 mesh 判断中央大泡泡，中央保持原来的推进方式
    const isCenterBubble = bubble.mesh === foregroundSphere;
    // 已选中或已经成为中央主泡泡的对象，停止前景推进
    if (
      bubble.mesh === selectedBubble ||
      (
        bubble.mesh === currentMainBubble &&
        interactionState !== InteractionState.FLOW &&
        interactionState !== InteractionState.INTRO
      )
    ) {
      return;
    }
    if (isCenterBubble) {
      const elapsed =
        time - foregroundAdvanceStartTime - bubble.delay;

      const progress = THREE.MathUtils.clamp(
        elapsed / 3.0,
        0,
        1
      );

      const eased =
        progress * progress * (3 - 2 * progress);
// 最后 25% 的推进阶段逐渐淡出
// 开始阶段逐渐淡入
const fadeIn = THREE.MathUtils.clamp(
  progress / 0.15,
  0,
  1
);

// 只淡入，不再自动淡出
bubble.mesh.material.opacity = fadeIn;
      bubble.mesh.position.lerpVectors(
        bubble.originalPosition,
        bubble.targetPosition,
        eased
      );
bubble.mesh.scale.copy(
  bubble.originalScale
).lerp(
  foregroundFinalScales[
    foregroundBubbleOriginalPositions.indexOf(bubble)
  ],
  eased
);

// 中央大泡泡到达最终位置后，进入等待交互状态
if (
  progress >= 1 &&
  interactionState === InteractionState.FLOW
) {
  interactionState = InteractionState.FOCUSED;

  console.log('中央泡泡已就位，等待握拳或选择！');
}

return;
}
    // 周围泡泡：分别记录循环开始时间
    const loopIndex = index;

    if (foregroundLoopStartTimes[loopIndex] === undefined) {
      foregroundLoopStartTimes[loopIndex] =
        foregroundAdvanceStartTime + bubble.delay;
    }

// 每颗周围泡泡只向镜头推进一次，完成后停留
const cycleDuration = 6.0;

const elapsed =
  time - foregroundLoopStartTimes[loopIndex];

// 还没轮到这颗泡泡启动
if (elapsed < 0) return;

// 单次推进，不再循环
const progress = THREE.MathUtils.clamp(
  elapsed / (cycleDuration * 0.85),
  0,
  1
);

// 平滑推进
const eased =
  progress * progress * (3 - 2 * progress);

bubble.mesh.position.lerpVectors(
  bubble.originalPosition,
  bubble.targetPosition,
  eased
);

bubble.mesh.scale.copy(
  bubble.originalScale
).lerp(
  foregroundFinalScales[
    foregroundBubbleOriginalPositions.indexOf(bubble)
  ],
  eased
);

// 保持可见，不再自动消失
bubble.mesh.material.opacity = 1;


    bubble.mesh.scale.copy(
      bubble.originalScale
    ).lerp(
      foregroundFinalScales[
        foregroundBubbleOriginalPositions.indexOf(bubble)
      ],
      eased
    );
  });
}

// =================================
// 11. 创建大泡泡
// =================================

const sphereGeometry = new THREE.SphereGeometry(
  1,
  96,
  96
);

const bigSphere = new THREE.Mesh(
  sphereGeometry,
  glassMaterial
);

// 大泡泡：位于房车后上方
bigSphere.position.set(-2.0, 2.0, -0.5);
bigSphere.scale.setScalar(0.30);

bubbleGroup.add(bigSphere);

// =================================
// =================================
// 12. 创建小泡泡
// =================================

const smallSphere = new THREE.Mesh(
  sphereGeometry,
  glassMaterial
);

// 小泡泡：位于房车后侧偏上
smallSphere.position.set(-3.1, 1.1, 0.5);
smallSphere.scale.setScalar(0.25);

bubbleGroup.add(smallSphere);

// =================================
// 13. 创建第二颗中等大小泡泡
// =================================

const mediumSphere = new THREE.Mesh(
  sphereGeometry,
  glassMaterial
);

mediumSphere.position.set(-2.2, 2.4, 0.8);
mediumSphere.scale.setScalar(0.22);

bubbleGroup.add(mediumSphere);
// =================================
// 14. 创建第三颗小泡泡
// =================================

const smallSphere2 = new THREE.Mesh(
  sphereGeometry,
  glassMaterial
);

smallSphere2.position.set(-3.2, 0.5, 0.7);
smallSphere2.scale.setScalar(0.16);

bubbleGroup.add(smallSphere2);
// =================================
// 15. 创建第四颗小泡泡（下方）
// =================================

const smallSphere3 = new THREE.Mesh(
  sphereGeometry,
  glassMaterial
);

smallSphere3.position.set(-2.8, -0.6, 0.7);
smallSphere3.scale.setScalar(0.17);

bubbleGroup.add(smallSphere3);
// =================================
// 16. 创建第五颗小泡泡（右下方）
// =================================

const smallSphere4 = new THREE.Mesh(
  sphereGeometry,
  glassMaterial
);

smallSphere4.position.set(0.2, -0.7, 0.9);
smallSphere4.scale.setScalar(0.13);

bubbleGroup.add(smallSphere4);
// =================================
// 17. 增加第二层后景泡泡
// =================================

const extraBackgroundBubbles = [];

const backgroundBubbleConfigs = [
  // 左上和左侧
  { x: -2.2, y: 1.3, z: 0.2, size: 0.22 },
  { x: -2.5, y: -0.7, z: 0.5, size: 0.20 },

  // 车顶上方
  { x: -1.1, y: 1.9, z: 0.3, size: 0.18 },
  { x: 1.3, y: 1.9, z: 0.6, size: 0.22 },

  // 右侧
  { x: 2.4, y: 1.1, z: 0.4, size: 0.20 },
  { x: 2.3, y: -0.8, z: 0.5, size: 0.18 },

  // 车身下方
  { x: 1.0, y: -1.6, z: 0.3, size: 0.22 },
  { x: -1.3, y: -1.6, z: 0.6, size: 0.16 }
];
backgroundBubbleConfigs.forEach((config) => {
  const sphere = new THREE.Mesh(
    sphereGeometry,
    glassMaterial
  );

  sphere.position.set(
    config.x,
    config.y,
    config.z
  );

  sphere.scale.setScalar(config.size);

  bubbleGroup.add(sphere);
  extraBackgroundBubbles.push(sphere);
});

// =================================
// 13. 设置泡泡漂浮参数
// =================================

const bubbles = [
  {
    mesh: bigSphere,
    baseY: 2.0,
    amplitude: 0.22,
    speed: 0.8,
    phase: 0
  },
  {
    mesh: smallSphere,
    baseY: 1.1,
    amplitude: 0.02,
    speed: 1.1,
    phase: 1.5
  },
  {
    mesh: mediumSphere,
    baseY: 2.4,
    amplitude: 0.18,
    speed: 0.9,
    phase: 2
  },
  {
    mesh: smallSphere2,
    baseY: 0.5,
    amplitude: 0.12,
    speed: 1.2,
    phase: 0.8
  },
  {
    mesh: smallSphere3,
    baseY: -0.6,
    amplitude: 0.13,
    speed: 1.0,
    phase: 2.5
  },
  {
    mesh: smallSphere4,
    baseY: -0.7,
    amplitude: 0.10,
    speed: 1.3,
    phase: 3
  }
  
];
// 新增后景泡泡：接入统一漂浮动画
bubbles.push(
  ...extraBackgroundBubbles.map((mesh, index) => ({
    mesh,
    baseY: mesh.position.y,
    amplitude: 0.10 + (index % 3) * 0.035,
    speed: 0.7 + (index % 4) * 0.2,
    phase: index * 0.8
  }))
);
// =================================
// MediaPipe：判断是否五指张开
// =================================

let openPalmFrames = 0;
// 握拳连续识别帧数
let closedFistFrames = 0;

// 手势触发冷却时间
let lastGestureTime = 0;

// 手势冷却时长（秒）
const gestureCooldown = 1.0;

// 手势冷却时长（秒）

// 判断五指是否张开
function isOpenPalm(landmarks) {

  const wrist = landmarks[0];

  function distance(a, b) {
    return Math.hypot(
      a.x - b.x,
      a.y - b.y
    );
  }

  // 判断四根手指是否伸直
  const fingers = [
    { tip: 8, pip: 6 },
    { tip: 12, pip: 10 },
    { tip: 16, pip: 14 },
    { tip: 20, pip: 18 }
  ];

  const extendedFingers = fingers.filter(finger => {
    return (
      distance(landmarks[finger.tip], wrist) >
      distance(landmarks[finger.pip], wrist) * 1.12
    );
  }).length;

  // 判断拇指是否张开
  const thumbExtended =
    distance(landmarks[4], wrist) >
    distance(landmarks[3], wrist) * 1.1;

  return extendedFingers === 4 && thumbExtended;
  }


// =================================
// 握拳识别
// =================================

function isClosedFist(landmarks) {
  function distance(a, b) {
    return Math.hypot(
      a.x - b.x,
      a.y - b.y
    );
  }

  const fingers = [
    { tip: 8, pip: 6, mcp: 5 },
    { tip: 12, pip: 10, mcp: 9 },
    { tip: 16, pip: 14, mcp: 13 },
    { tip: 20, pip: 18, mcp: 17 }
  ];

  const foldedFingers = fingers.filter(finger => {
    return (
      distance(
        landmarks[finger.tip],
        landmarks[finger.mcp]
      ) <
      distance(
        landmarks[finger.pip],
        landmarks[finger.mcp]
      ) * 1.05
    );
  }).length;

  return foldedFingers >= 3;
}

// =================================
// 食指指向识别
// =================================

function isPointingGesture(landmarks) {

  // 使用三维距离，减少手掌转动带来的影响
  function distance3D(a, b) {
    return Math.hypot(
      a.x - b.x,
      a.y - b.y,
      a.z - b.z
    );
  }

  // =================================
  // 1. 判断食指是否伸直
  // =================================

  const indexExtended =
    distance3D(landmarks[8], landmarks[5]) >
    distance3D(landmarks[6], landmarks[5]) * 1.15;

  // =================================
  // 2. 判断其他三根手指是否弯曲
  // =================================

  const otherFingers = [
    { tip: 12, pip: 10, mcp: 9 },
    { tip: 16, pip: 14, mcp: 13 },
    { tip: 20, pip: 18, mcp: 17 }
  ];

  const otherFingersFolded =
    otherFingers.filter(finger => {

      const tipDistance = distance3D(
        landmarks[finger.tip],
        landmarks[finger.mcp]
      );

      const pipDistance = distance3D(
        landmarks[finger.pip],
        landmarks[finger.mcp]
      );

      return tipDistance < pipDistance * 1.2;

    }).length;

  return (
    indexExtended &&
    otherFingersFolded >= 2
  );
}
// =================================
// 挥手识别
// =================================

function detectWave(landmarks) {
  const wristX = landmarks[0].x;

  waveFrames++;

  if (lastWaveX !== null) {
    const deltaX = wristX - lastWaveX;

    // 忽略手部轻微抖动
    if (Math.abs(deltaX) > 0.025) {
      const currentDirection = deltaX > 0 ? 1 : -1;

      if (
        lastWaveDirection !== 0 &&
        currentDirection !== lastWaveDirection
      ) {
        waveDirectionChanges++;
      }

      lastWaveDirection = currentDirection;
    }
  }

  lastWaveX = wristX;

  if (
    waveFrames >= 8 &&
    waveDirectionChanges >= 3
  ) {
    waveFrames = 0;
    lastWaveX = null;
    waveDirectionChanges = 0;
    lastWaveDirection = 0;

    return true;
  }

  return false;
}
// =================================
// 创建中央泡泡破裂效果
// =================================

function createBurstParticles() {
  // 获取当前中央泡泡的位置
  const center = currentMainBubble.position.clone();

  // 创建小泡泡
  const particleCount = 36;

  for (let i = 0; i < particleCount; i++) {
    const particleMaterial =
  currentMainBubble.material.clone();

particleMaterial.transparent = true;
particleMaterial.opacity = 1;
particleMaterial.depthWrite = false;

const particle = new THREE.Mesh(
  new THREE.SphereGeometry(1, 16, 16),
  particleMaterial
);

    // 随机生成向外散开的方向
    const direction = new THREE.Vector3(
      Math.random() * 2 - 1,
      Math.random() * 2 - 1,
      Math.random() * 2 - 1
    ).normalize();

    // 设置初始位置
    particle.position.copy(center);

    // 设置小泡泡大小
    const size = 0.16 + Math.random() * 0.20;
    particle.scale.setScalar(size);

    // 保存运动信息
    burstParticles.push({
      mesh: particle,
      direction,
      speed: 1.2 + Math.random() * 0.75,
      rotationSpeed: Math.random() * 0.04
    });

    foregroundBubbleGroup.add(particle);
  }

  burstStartTime = clock.getElapsedTime();
}
// =================================
// 食指瞄准泡泡
// =================================

let lastAimDebugKey = '';

// =================================
// 食指触发：自动选择下一颗泡泡
// =================================

function updateBubbleAim(time) {

  // 食指收回后，允许下一次触发
  if (!isPointing) {
    pointingSelectionLocked = false;
  }
console.log('选中条件检查：', {
  interactionState,
  isPointing,
  pointingSelectionLocked,
  isTransitioning,
  selectedBubble
});
  // 只有在选择状态、检测到食指且没有锁定时触发
  if (
    interactionState !== InteractionState.SELECT ||
    !isPointing ||
    pointingSelectionLocked ||
    isTransitioning
  ) {
    return;
  }

  // 自动寻找下一颗可用泡泡
  const nextBubble = clickableBubbles.find(mesh => {
    return (
      mesh !== currentMainBubble &&
      mesh.visible &&
      mesh.material.opacity > 0.1
    );
  });
if (!nextBubble) {
  console.log('没有找到可选择的泡泡');

  console.log('当前交互状态：', interactionState);
  console.log('当前中央泡泡：', currentMainBubble);

  console.table(
    clickableBubbles.map((mesh, index) => ({
      index,
      visible: mesh.visible,
      opacity: mesh.material.opacity,
      isCurrent: mesh === currentMainBubble,
      position: mesh.position.toArray()
    }))
  );

  return;
  }

  // 锁定本次食指触发，避免连续重复选择
  pointingSelectionLocked = true;

  selectedBubble = nextBubble;

  // 记录泡泡原始位置和大小
  transitionStartPosition.copy(
    selectedBubble.position
  );

  transitionStartScale.copy(
    selectedBubble.scale
  );

  // 启动自动转场
  transitionStartTime = time;
  isTransitioning = true;

  interactionState = InteractionState.TRANSITION;

  console.log('检测到食指！自动开始泡泡转场。');
}

// =================================
// 更新泡泡自动转场动画
// =================================

function updateBubbleTransition(time) {
  if (
    !isTransitioning ||
    selectedBubble === null ||
    transitionStartTime === null
  ) {
    return;
  }

  const elapsed = time - transitionStartTime;

  const progress = THREE.MathUtils.clamp(
    elapsed / transitionDuration,
    0,
    1
  );

  // 平滑缓动
  const eased = progress * progress * (3 - 2 * progress);

  // 泡泡从原位置移动到画面中央
  selectedBubble.position.lerpVectors(
    transitionStartPosition,
    transitionTargetPosition,
    eased
  );

  // 泡泡逐渐放大
  selectedBubble.scale.lerpVectors(
    transitionStartScale,
    foregroundFinalScales[0],
    eased
  );

  // 转场完成
  if (progress >= 1) {
    currentMainBubble = selectedBubble;

    currentMainBubble.position.copy(
      transitionTargetPosition
    );

    currentMainBubble.scale.copy(
      foregroundFinalScales[0]
    );

    currentMainBubble.material.opacity = 1;
    currentMainBubble.material.transparent = false;

    selectedBubble = null;
    hoveredBubble = null;
    hoveredBubbleOriginalScale = null;

    transitionStartTime = null;
    isTransitioning = false;

    interactionState = InteractionState.FOCUSED;

    console.log('新泡泡已到达中央！等待下一次握拳破裂。');
  }
}
// =================================
// 更新泡泡破裂动画
// =================================

function updateBurstParticles(time) {
  if (burstStartTime === null) return;

  const elapsed = time - burstStartTime;

  const progress = THREE.MathUtils.clamp(
    elapsed / burstDuration,
    0,
    1
  );

  burstParticles.forEach((particle) => {
    const mesh = particle.mesh;

    // 向四周散开
    mesh.position.addScaledVector(
      particle.direction,
      particle.speed * 0.016
    );

    // 逐渐缩小
    const scale = 1 - progress;
    mesh.scale.multiplyScalar(0.98);

    // 逐渐透明
    mesh.material.opacity = 1 - progress;
  });

  // 动画结束，清理粒子
  if (progress >= 1) {
        // 记录本次完成破裂的泡泡
    if (currentMainBubble) {
      burstCompletedBubbles.add(currentMainBubble);
    }

    // 检查是否所有前景泡泡都已完成交互
  allBubblesCompleted =
  burstCompletedBubbles.size >= 4;
  // 记录泡泡破裂完成进度
console.log('泡泡破裂进度检查：', {
  completed: burstCompletedBubbles.size,
  total: 17
});

    console.log('泡泡交互进度：', {
      completed: burstCompletedBubbles.size,
      total: foregroundBubbleOriginalPositions.length,
      allCompleted: allBubblesCompleted
    });
    burstParticles.forEach((particle) => {
      foregroundBubbleGroup.remove(particle.mesh);
      particle.mesh.geometry.dispose();
      particle.mesh.material.dispose();
    });

    burstParticles = [];
    burstStartTime = null;
    isBursting = false;
interactionState = InteractionState.SELECT;

// 第一颗泡泡：显示开场介绍
if (bubbleMessageIndex === 0) {
  showBubbleMessage(
    'Have A Nice Day',
    'A little journey to slow down and enjoy the moment.',
    8000
  );

  messageInstructions.style.display = 'flex';

  isIntroShowing = true;
  pointingFrames = 0;

  setTimeout(() => {
    isIntroShowing = false;
    console.log('开场介绍结束，可以开始选择泡泡！');
  }, 9200);

} else {
  // 第二颗及之后的泡泡：依次显示情绪文案
  const message = bubbleMessages[
    (bubbleMessageIndex - 1) % bubbleMessages.length
  ];

  messageInstructions.style.display = 'none';

 showBubbleMessage(message.title, message.subtitle, 6000);
  // 播放当前文案对应的音乐
const audioIndex = (bubbleMessageIndex - 1) % bubbleAudios.length;

// 第四句情绪文案展示并淡出完成后，启动泡泡聚拢
if (bubbleMessageIndex === 4) {
  setTimeout(() => {
    if (!isEnding) {
      const endingTime = clock.getElapsedTime();

      isEnding = true;
      endingStartTime = endingTime;

      startEndingGather(endingTime);

      console.log('四句情绪文案全部展示完成，开始恢复初始构图！');
    }
  }, 7200);
}

playBubbleAudio(audioIndex);
}

bubbleMessageIndex++;

console.log('泡泡破裂完成，请选择下一颗泡泡！');
  }
}
// =================================
// 14. 动画循环
// =================================

function animate() {
  requestAnimationFrame(animate);

const time = clock.getElapsedTime();

// =================================
// 检测五指张开手势
// =================================

if (
  handLandmarker &&
  video &&
  video.readyState >= 2 &&
  video.currentTime !== lastVideoTime
) {
  lastVideoTime = video.currentTime;

  const results = handLandmarker.detectForVideo(
  video,
  performance.now()
);

if (results.landmarks.length > 0) {
  const landmarks = results.landmarks[0];
  
  console.log('结束触发前检查：', {
  allBubblesCompleted,
  isEnding,
  isOpenPalm: isOpenPalm(landmarks)
});
   
// 泡泡聚拢完成后，才允许挥手结束
if (
  isEnding &&
  endingGatherCompleted &&
  !endingDriveCompleted
) {
  if (isOpenPalm(landmarks)) {

    // 必须真正检测到左右挥手，才启动驶离
    if (detectWave(landmarks)) {
      startEndingDrive(time);
      console.log('挥手识别成功！房车开始驶离。');
    }

  } else {
    // 手掌没有张开，重置挥手计数
    waveFrames = 0;
    lastWaveX = null;
    waveDirectionChanges = 0;
    lastWaveDirection = 0;
  }
}

  
  // =================================
// 更新食指指向位置
// =================================

// 先检测握拳
const fistResult = isClosedFist(landmarks);

// 握拳时，禁止同时识别为食指
const pointingResult =
  !fistResult && isPointingGesture(landmarks);

console.log('手势检测：', {
  握拳: fistResult,
  食指: pointingResult
});
console.log('五指计数状态：', {
  openPalmFrames,
  fistResult,
  isOpenPalm: isOpenPalm(landmarks)
});

if (pointingResult) {
  pointingFrames++;
  notPointingFrames = 0;

  // 连续3帧识别成功，才确认指向
 if (pointingFrames >= 3 && !isIntroShowing) {
    isPointing = true;
    console.log('食指状态已激活！', {
  pointingFrames,
  isPointing
});
  }

} else {
  notPointingFrames++;
  pointingFrames = 0;

  // 握拳时立即取消食指状态
  if (fistResult || notPointingFrames >= 10) {
    isPointing = false;
    console.log('食指状态已取消！', {
  notPointingFrames,
  fistResult
});
  }
}

// 持续更新指尖位置
if (isPointing) {
  handPointer.x = (1 - landmarks[8].x) * 2 - 1;
  handPointer.y = -(landmarks[8].y * 2 - 1);

}

      // =================================
      // 判断五指张开
      // =================================
      // =================================
// 判断五指张开：启动前景泡泡
// =================================

if (isOpenPalm(landmarks)) {
  openPalmFrames++;
  console.log('五指分支执行：', openPalmFrames);
  console.log('五指张开识别成功，连续帧数：', openPalmFrames);
  closedFistFrames = 0;

  if (
    openPalmFrames >= 5 &&
    foregroundAdvanceStartTime === null &&
    time - lastGestureTime > gestureCooldown
  ) {
    foregroundAdvanceStartTime = time;
    interactionState = InteractionState.FLOW;
    lastGestureTime = time;

    console.log('五指张开！前景泡泡开始涌出！');
  }
}

      // =================================
      // 判断握拳
      // =================================
     else if (fistResult) { 
       closedFistFrames++;
openPalmFrames = 0;
console.log('握拳分支重置五指计数');

        if (
          closedFistFrames >= 5 &&
          !isBursting &&
          time - lastGestureTime > gestureCooldown
        ) {
          console.log('启动条件检查：', {
  openPalmFrames,
  foregroundAdvanceStartTime,
  time,
  lastGestureTime,
  gestureCooldown,
  cooldownPassed: time - lastGestureTime > gestureCooldown
});
          if (interactionState === InteractionState.FOCUSED) {
            interactionState = InteractionState.BURST;
            isBursting = true;
            lastGestureTime = time;

            createBurstParticles();
            currentMainBubble.visible = false;

            console.log('握拳！中央泡泡破裂！');
          }

          else if (
            interactionState === InteractionState.SELECT &&
            hoveredBubble !== null
          ) {
            selectedBubble = hoveredBubble;
            interactionState = InteractionState.TRANSITION;
            isTransitioning = true;
            lastGestureTime = time;

            console.log('已确认选择下一颗泡泡！', selectedBubble);
          }
        }
      }

      // =================================
      // 其他手势
      // =================================
      else {
        openPalmFrames = 0;
        closedFistFrames = 0;
      }

} else {
  openPalmFrames = 0;
  closedFistFrames = 0;
}
}

// =================================
// 前景泡泡与结束动画
// =================================

if (isEnding) {

  // 第一阶段：泡泡向房车周围聚拢
  if (!endingGatherCompleted) {
    updateEndingGather(time);
  }

  // 第二阶段：房车带着泡泡驶向远方
  else if (!endingDriveCompleted) {
    updateEndingDrive(time);
  }

} else {
  // 正常前景泡泡推进
  updateForegroundAdvance(time);
}
// 结束动画期间暂停普通泡泡交互
if (!isEnding) {
  // 更新泡泡破裂动画
  updateBurstParticles(time);

  // 更新食指瞄准目标
  updateBubbleAim(time);

  // 更新泡泡自动转场动画
  updateBubbleTransition(time);
}

  // 房车驶入动画
  if (
    camper &&
    driveStartTime !== null &&
    !sceneReady
  ) {// 房车开始驶入时，两组泡泡同时出现
bubbleGroup.visible = true;
foregroundBubbleGroup.visible = true;
    const progress = Math.min(
      (time - driveStartTime) / driveDuration,
      1
    );
   

    // 平滑缓动
    const eased = progress * progress * (3 - 2 * progress);

    camper.position.x =
      camperStartX +
      (camperEndX - camperStartX) * eased;
// 泡泡跟随房车，从起点逐渐移动到最终展示位置
const bubbleFollowProgress = THREE.MathUtils.clamp(
  progress / 1,
  0,
  1
);

const bubbleFollowEased =
  bubbleFollowProgress *
  bubbleFollowProgress *
  (3 - 2 * bubbleFollowProgress);

// 泡泡从房车起点移动到最终画面位置
bubbleGroup.position.x =
  camperStartX * (1 - bubbleFollowEased);
  // 前景泡泡群跟随房车一起驶入
foregroundBubbleGroup.position.x =
  camperStartX * (1 - eased);

// 保持泡泡原始大小
bubbleGroup.scale.setScalar(1.25);
console.log('泡泡破裂进度：', progress);
    if (progress >= 1) {
      camper.position.x = camperEndX;
      sceneReady = true;

      console.log('房车驶入完成！');
    }
  }

  // 泡泡漂浮动画
  // 前景泡泡群：房车停下后逐渐展开
  bubbles.forEach((bubble) => {
    const sphere = bubble.mesh;

    sphere.position.y =
      bubble.baseY +
      Math.sin(time * bubble.speed + bubble.phase) *
      bubble.amplitude;

    sphere.rotation.y += 0.002;
    sphere.rotation.x += 0.0008;
  });
  // 前景泡泡独立漂浮动画
  foregroundSphere.position.y =
    Math.sin(time * 0.7) * 0.08;

  foregroundSphere.rotation.y += 0.001;

 if (foregroundAdvanceStartTime === null) {
  foregroundSphere2.position.y =
    1.2 + Math.sin(time * 1.1 + 1.5) * 0.15;
}

  foregroundSphere2.rotation.y += 0.002;
  // 其他前景泡泡：轻柔上下漂浮
if (foregroundAdvanceStartTime === null) {
  foregroundSphere3.position.y =
    -1.1 + Math.sin(time * 0.8 + 2.0) * 0.08;
}

if (foregroundAdvanceStartTime === null) {
  foregroundSphere4.position.y =
    -1.3 + Math.sin(time * 1.0 + 3.0) * 0.06;
}

if (foregroundAdvanceStartTime === null) {
  foregroundSphere5.position.y =
    1.3 + Math.sin(time * 0.9 + 1.0) * 0.09;
}

foregroundExtraBubbles.forEach((bubble) => {
  const mesh = bubble.mesh;

  const floatY =
    bubble.baseY +
    Math.sin(time * bubble.speed + bubble.phase) *
    bubble.amplitude;

  // 尚未启动推进时，正常上下漂浮
  if (foregroundAdvanceStartTime === null) {
    mesh.position.y = floatY;
  }
});
  // 渲染场景
  renderer.render(scene, camera);
}
// =================================
// 临时测试：按空格键启动前景泡泡
// =================================

window.addEventListener('keydown', (event) => {
  if (event.code === 'Space') {
    if (foregroundAdvanceStartTime === null) {
      foregroundAdvanceStartTime = clock.getElapsedTime();
      console.log('前景泡泡依次向前启动！');
    }
  }
});
animate();

// =================================
// 15. 浏览器窗口适配
// =================================

window.addEventListener('resize', () => {
  const newAspect = window.innerWidth / window.innerHeight;

  // 正交相机可视范围
  camera.left = -viewHeight * newAspect / 2;
  camera.right = viewHeight * newAspect / 2;
  camera.top = viewHeight / 2;
  camera.bottom = -viewHeight / 2;

  camera.updateProjectionMatrix();

  // 更新渲染器尺寸
  renderer.setSize(
    window.innerWidth,
    window.innerHeight
  );

  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio, 2)
  );
});
