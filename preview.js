const DEFAULT_MASTER = {
  id: 'qw',
  sceneImage: 'qw.png',
  screenPoints: [
    { x: 0.181415, y: 0.323328 },
    { x: 0.859419, y: 0.323328 },
    { x: 0.859167, y: 0.678109 },
    { x: 0.18, y: 0.678109 },
  ],
  screenSize: { width: 1024, height: 768 },
  screenCornerRadius: 28,
};



const masterJsonInput = document.getElementById('masterJsonInput');
const sceneInput = document.getElementById('sceneInput');
const contentInput = document.getElementById('contentInput');
const clearImageBtn = document.getElementById('clearImageBtn');
const fitMode = document.getElementById('fitMode');
const scaleRange = document.getElementById('scaleRange');
const offsetXRange = document.getElementById('offsetXRange');
const offsetYRange = document.getElementById('offsetYRange');
const radiusRange = document.getElementById('radiusRange');
const scaleValue = document.getElementById('scaleValue');
const offsetXValue = document.getElementById('offsetXValue');
const offsetYValue = document.getElementById('offsetYValue');
const radiusValue = document.getElementById('radiusValue');
const resetViewBtn = document.getElementById('resetViewBtn');
const toggleGuideBtn = document.getElementById('toggleGuideBtn');
const masterIdText = document.getElementById('masterIdText');
const sceneImageText = document.getElementById('sceneImageText');
const pointCountText = document.getElementById('pointCountText');
const sceneCanvas = document.getElementById('sceneCanvas');
const sceneImage = document.getElementById('sceneImage');
const screenSurface = document.getElementById('screenSurface');
const screenFrame = document.getElementById('screenFrame');
const contentImage = document.getElementById('contentImage');
const pointsOverlay = document.getElementById('pointsOverlay');
const emptyHint = document.getElementById('emptyHint');
const autoLoadHint = document.getElementById('autoLoadHint');


const placeholderSvg = encodeURIComponent(`
  <svg xmlns="http://www.w3.org/2000/svg" width="1024" height="768" viewBox="0 0 1024 768">

    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#eef2ff" />
        <stop offset="100%" stop-color="#d9e4ff" />
      </linearGradient>
    </defs>
    <rect width="1024" height="768" rx="48" fill="url(#g)" />
    <rect x="72" y="60" width="880" height="648" rx="36" fill="#ffffff" opacity="0.92" />
    <text x="512" y="338" text-anchor="middle" font-size="48" fill="#4963d3" font-family="Arial, PingFang SC, Microsoft YaHei">上传你的截图</text>
    <text x="512" y="408" text-anchor="middle" font-size="28" fill="#6f7ba6" font-family="Arial, PingFang SC, Microsoft YaHei">会自动贴进当前 Pad 母版</text>

  </svg>
`);

const state = {
  master: structuredClone(DEFAULT_MASTER),
  fitMode: 'contain',

  scale: 1,
  offsetX: 0,
  offsetY: 0,
  radius: DEFAULT_MASTER.screenCornerRadius,
  showGuide: false,
  canvasWidth: 0,
  canvasHeight: 0,
  contentSrc: `data:image/svg+xml;charset=utf-8,${placeholderSvg}`,
  customSceneSrc: '',
  customSceneName: '',
};


function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsText(file, 'utf-8');
  });
}

function getBaseName(fileName) {
  return fileName.replace(/\.[^./\\]+$/, '');
}

function createMasterConfig(parsed) {
  return {
    ...structuredClone(DEFAULT_MASTER),
    ...parsed,
    screenSize: parsed.screenSize || DEFAULT_MASTER.screenSize,
    screenCornerRadius: parsed.screenCornerRadius ?? DEFAULT_MASTER.screenCornerRadius,
  };
}

function applyMasterConfig(parsed) {
  state.master = createMasterConfig(parsed);
  state.radius = state.master.screenCornerRadius;
  radiusRange.value = String(state.radius);
  updateMeta();
  updateControls();
}

function setAutoLoadHint(message, tone = '') {
  if (!autoLoadHint) return;
  autoLoadHint.textContent = message;
  autoLoadHint.dataset.tone = tone;
}

async function tryAutoLoadMasterBySceneName(fileName) {
  const baseName = getBaseName(fileName);
  if (!baseName) return false;

  const jsonFileName = `${baseName}.json`;
  const jsonUrl = new URL(jsonFileName, window.location.href);
  jsonUrl.searchParams.set('v', `${Date.now()}`);

  try {
    const response = await fetch(jsonUrl);
    if (!response.ok) {
      setAutoLoadHint(`未找到同名母版 ${jsonFileName}，当前继续使用 ${state.master.id} 点位。`, 'warning');
      return false;
    }

    const parsed = JSON.parse(await response.text());
    applyMasterConfig(parsed);
    masterJsonInput.value = '';
    setAutoLoadHint(`已自动加载 ${jsonFileName}。`, 'success');
    return true;
  } catch {
    const message =
      window.location.protocol === 'file:'
        ? `当前是本地文件模式，浏览器不允许自动读取 ${jsonFileName}，请手动上传 JSON。`
        : `自动读取 ${jsonFileName} 失败，当前继续使用 ${state.master.id} 点位。`;
    setAutoLoadHint(message, 'warning');
    return false;
  }
}


function gaussianSolve(matrix, vector) {
  const n = vector.length;
  const augmented = matrix.map((row, rowIndex) => [...row, vector[rowIndex]]);

  for (let pivot = 0; pivot < n; pivot += 1) {
    let maxRow = pivot;

    for (let row = pivot + 1; row < n; row += 1) {
      if (Math.abs(augmented[row][pivot]) > Math.abs(augmented[maxRow][pivot])) {
        maxRow = row;
      }
    }

    if (Math.abs(augmented[maxRow][pivot]) < 1e-10) {
      throw new Error('透视矩阵计算失败');
    }

    [augmented[pivot], augmented[maxRow]] = [augmented[maxRow], augmented[pivot]];

    const divisor = augmented[pivot][pivot];
    for (let col = pivot; col <= n; col += 1) {
      augmented[pivot][col] /= divisor;
    }

    for (let row = 0; row < n; row += 1) {
      if (row === pivot) continue;
      const factor = augmented[row][pivot];
      for (let col = pivot; col <= n; col += 1) {
        augmented[row][col] -= factor * augmented[pivot][col];
      }
    }
  }

  return augmented.map((row) => row[n]);
}

function computeHomography(srcPoints, dstPoints) {
  const matrix = [];
  const vector = [];

  for (let index = 0; index < 4; index += 1) {
    const { x, y } = srcPoints[index];
    const { x: u, y: v } = dstPoints[index];

    matrix.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    vector.push(u);
    matrix.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    vector.push(v);
  }

  const [a, b, c, d, e, f, g, h] = gaussianSolve(matrix, vector);
  return [a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, 1];
}

function updateMeta() {
  masterIdText.textContent = state.master.id;
  sceneImageText.textContent = state.customSceneName || state.master.sceneImage;
  pointCountText.textContent = String(state.master.screenPoints.length);
}


function updateControls() {
  scaleValue.textContent = state.scale.toFixed(2);
  offsetXValue.textContent = String(state.offsetX);
  offsetYValue.textContent = String(state.offsetY);
  radiusValue.textContent = String(state.radius);
}

function updateCanvasSize() {
  if (!sceneImage.naturalWidth || !sceneImage.naturalHeight) return;

  const maxWidth = Math.min(window.innerWidth - 440, 1100);
  const maxHeight = window.innerHeight - 180;
  const scale = Math.min(maxWidth / sceneImage.naturalWidth, maxHeight / sceneImage.naturalHeight, 1);

  state.canvasWidth = Math.round(sceneImage.naturalWidth * scale);
  state.canvasHeight = Math.round(sceneImage.naturalHeight * scale);

  sceneCanvas.style.width = `${state.canvasWidth}px`;
  sceneCanvas.style.height = `${state.canvasHeight}px`;
}

function getDisplayPoints() {
  return state.master.screenPoints.map((point) => ({
    x: point.x * state.canvasWidth,
    y: point.y * state.canvasHeight,
  }));
}

function drawGuide() {
  if (!state.showGuide) {
    pointsOverlay.innerHTML = '';
    pointsOverlay.classList.add('hidden');
    toggleGuideBtn.textContent = '显示四角';
    return;
  }

  const displayPoints = getDisplayPoints();
  pointsOverlay.setAttribute('viewBox', `0 0 ${state.canvasWidth} ${state.canvasHeight}`);
  pointsOverlay.setAttribute('width', String(state.canvasWidth));
  pointsOverlay.setAttribute('height', String(state.canvasHeight));

  const polygon = `<polygon points="${displayPoints.map((point) => `${point.x},${point.y}`).join(' ')}" fill="rgba(124,156,255,0.14)" stroke="#7c9cff" stroke-width="3"></polygon>`;
  const circles = displayPoints
    .map((point, index) => `
      <circle cx="${point.x}" cy="${point.y}" r="8" fill="#7c9cff"></circle>
      <text x="${point.x + 12}" y="${point.y - 12}" fill="#ffffff" font-size="18">${index + 1}</text>
    `)
    .join('');

  pointsOverlay.innerHTML = `${polygon}${circles}`;
  pointsOverlay.classList.remove('hidden');
  toggleGuideBtn.textContent = '隐藏四角';
}

function updateContentStyle() {
  contentImage.style.objectFit = state.fitMode;
  contentImage.style.transform = `translate(${state.offsetX}px, ${state.offsetY}px) scale(${state.scale})`;
}

function applyScreenMask() {
  screenSurface.style.borderRadius = `${state.radius}px`;
  screenFrame.style.borderRadius = `${state.radius}px`;
  screenSurface.style.clipPath = `inset(0 round ${state.radius}px)`;
}

function renderPreview() {
  if (!sceneImage.naturalWidth || !sceneImage.naturalHeight || state.master.screenPoints.length !== 4) return;

  updateCanvasSize();

  const displayPoints = getDisplayPoints();
  const width = state.master.screenSize?.width || DEFAULT_MASTER.screenSize.width;
  const height = state.master.screenSize?.height || DEFAULT_MASTER.screenSize.height;
  const matrix3d = computeHomography(
    [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height },
    ],
    displayPoints,
  );

  screenSurface.style.width = `${width}px`;
  screenSurface.style.height = `${height}px`;
  screenSurface.style.transform = `matrix3d(${matrix3d.join(',')})`;
  screenSurface.classList.remove('hidden');

  applyScreenMask();
  updateContentStyle();
  drawGuide();
}

function loadSceneSource() {
  sceneCanvas.classList.add('loading');
  sceneImage.classList.add('hidden');
  emptyHint.classList.remove('hidden');
  sceneImage.src = state.customSceneSrc || `./${state.master.sceneImage}`;
}

async function handleContentInput(event) {
  const [file] = event.target.files || [];
  if (!file) return;

  state.contentSrc = await readFileAsDataUrl(file);
  contentImage.src = state.contentSrc;
}

async function handleMasterJsonInput(event) {
  const [file] = event.target.files || [];
  if (!file) return;

  const text = await readFileAsText(file);
  const parsed = JSON.parse(text);

  applyMasterConfig(parsed);
  setAutoLoadHint(`已手动加载 ${file.name}。`, 'success');
  loadSceneSource();
}

async function handleSceneInput(event) {
  const [file] = event.target.files || [];
  if (!file) return;

  state.customSceneSrc = await readFileAsDataUrl(file);
  state.customSceneName = file.name;
  updateMeta();
  await tryAutoLoadMasterBySceneName(file.name);
  loadSceneSource();
}


function resetView() {
  state.fitMode = 'contain';
  state.scale = 1;
  state.offsetX = 0;
  state.offsetY = 0;
  fitMode.value = 'contain';
  scaleRange.value = '1';

  offsetXRange.value = '0';
  offsetYRange.value = '0';
  updateControls();
  updateContentStyle();
}

masterJsonInput.addEventListener('change', handleMasterJsonInput);
sceneInput.addEventListener('change', handleSceneInput);
contentInput.addEventListener('change', handleContentInput);
clearImageBtn.addEventListener('click', () => {
  state.contentSrc = `data:image/svg+xml;charset=utf-8,${placeholderSvg}`;
  contentImage.src = state.contentSrc;
  contentInput.value = '';
});

fitMode.addEventListener('change', (event) => {
  state.fitMode = event.target.value;
  updateContentStyle();
});

scaleRange.addEventListener('input', (event) => {
  state.scale = Number(event.target.value);
  updateControls();
  updateContentStyle();
});

offsetXRange.addEventListener('input', (event) => {
  state.offsetX = Number(event.target.value);
  updateControls();
  updateContentStyle();
});

offsetYRange.addEventListener('input', (event) => {
  state.offsetY = Number(event.target.value);
  updateControls();
  updateContentStyle();
});

radiusRange.addEventListener('input', (event) => {
  state.radius = Number(event.target.value);
  updateControls();
  applyScreenMask();
});

resetViewBtn.addEventListener('click', resetView);

toggleGuideBtn.addEventListener('click', () => {
  state.showGuide = !state.showGuide;
  drawGuide();
});

window.addEventListener('resize', renderPreview);

sceneImage.addEventListener('load', () => {
  sceneCanvas.classList.remove('loading');
  sceneImage.classList.remove('hidden');
  emptyHint.classList.add('hidden');
  renderPreview();
});

contentImage.src = state.contentSrc;
updateMeta();
updateControls();
setAutoLoadHint('上传场景图后，会优先尝试读取同名母版 JSON。');
resetView();
loadSceneSource();

