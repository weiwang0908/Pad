const sceneInput = document.getElementById('sceneInput');
const canvasZoomRange = document.getElementById('canvasZoomRange');
const canvasZoomValue = document.getElementById('canvasZoomValue');
const cornerRadiusRange = document.getElementById('cornerRadiusRange');
const cornerRadiusValue = document.getElementById('cornerRadiusValue');
const pickPointsBtn = document.getElementById('pickPointsBtn');
const showCrosshairBtn = document.getElementById('showCrosshairBtn');
const showMagnifierBtn = document.getElementById('showMagnifierBtn');
const showCornerGuideBtn = document.getElementById('showCornerGuideBtn');
const undoPointBtn = document.getElementById('undoPointBtn');

const resetPointsBtn = document.getElementById('resetPointsBtn');

const downloadJsonBtn = document.getElementById('downloadJsonBtn');
const copyJsonBtn = document.getElementById('copyJsonBtn');
const jsonPreview = document.getElementById('jsonPreview');
const statusText = document.getElementById('statusText');
const sceneCanvas = document.getElementById('sceneCanvas');
const sceneImage = document.getElementById('sceneImage');
const cornerGuideSurface = document.getElementById('cornerGuideSurface');
const cornerGuideFrame = document.getElementById('cornerGuideFrame');
const pointsOverlay = document.getElementById('pointsOverlay');
const sceneMagnifier = document.getElementById('sceneMagnifier');
const sceneMagnifierView = document.getElementById('sceneMagnifierView');
const sceneMagnifierMeta = document.getElementById('sceneMagnifierMeta');
const emptyHint = document.getElementById('emptyHint');
const pointChips = Array.from(document.querySelectorAll('.point-chip'));

const pointXInput = document.getElementById('pointXInput');
const pointYInput = document.getElementById('pointYInput');
const nudgeStepSelect = document.getElementById('nudgeStepSelect');
const nudgeUpBtn = document.getElementById('nudgeUpBtn');
const nudgeRightBtn = document.getElementById('nudgeRightBtn');
const nudgeDownBtn = document.getElementById('nudgeDownBtn');
const nudgeLeftBtn = document.getElementById('nudgeLeftBtn');
const screenPreset = document.getElementById('screenPreset');

const SCREEN_SIZE_PRESETS = {
  landscape: { width: 1024, height: 768 },
  portrait: { width: 768, height: 1024 },
};
const POINT_LABELS = ['左上', '右上', '右下', '左下'];
const MAGNIFIER_SIZE = 200;
const MAGNIFIER_ZOOM = 6;



const state = {
  sceneSrc: '',
  sceneFileName: 'scene.png',
  picking: false,
  points: [],
  canvasWidth: 0,
  canvasHeight: 0,
  canvasZoom: 1,
  selectedPointIndex: null,
  screenCornerRadius: 28,
  screenSizePreset: 'landscape',
  showCrosshair: false,
  showMagnifier: false,
  showCornerGuide: false,
  hoverPoint: null,
  magnifierPinnedToPoint: false,
};





function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function slugifyFileName(fileName) {
  return fileName.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, '-');
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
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

function setStatus(message) {
  statusText.textContent = message;
}

function getNudgeStep() {
  return Number(nudgeStepSelect.value);
}

function buildJson() {
  return {
    id: slugifyFileName(state.sceneFileName || 'scene'),
    sceneImage: state.sceneFileName,
    screenPoints: state.points,
    screenSize: SCREEN_SIZE_PRESETS[state.screenSizePreset],
    screenCornerRadius: state.screenCornerRadius,
  };
}


function updateJsonPreview() {
  jsonPreview.value = JSON.stringify(buildJson(), null, 2);
}

function updateRangeText() {
  canvasZoomValue.textContent = `${state.canvasZoom.toFixed(2)}x`;
  cornerRadiusValue.textContent = String(state.screenCornerRadius);
}

function updateSceneCanvasSize() {
  if (!sceneImage.naturalWidth || !sceneImage.naturalHeight) return;

  const maxWidth = Math.max(window.innerWidth - 440, 320);
  const maxHeight = Math.max(window.innerHeight - 48, 320);
  const fitScale = Math.min(maxWidth / sceneImage.naturalWidth, maxHeight / sceneImage.naturalHeight, 1);
  const scale = fitScale * state.canvasZoom;

  state.canvasWidth = Math.round(sceneImage.naturalWidth * scale);
  state.canvasHeight = Math.round(sceneImage.naturalHeight * scale);

  sceneCanvas.style.width = `${state.canvasWidth}px`;
  sceneCanvas.style.height = `${state.canvasHeight}px`;
  sceneCanvas.classList.remove('empty-state');
  emptyHint.classList.add('hidden');
}

function getDisplayPoints() {
  return state.points.map((point) => ({
    x: point.x * state.canvasWidth,
    y: point.y * state.canvasHeight,
  }));
}

function renderCornerGuide(displayPoints = getDisplayPoints()) {
  if (!state.showCornerGuide || !state.sceneSrc || displayPoints.length !== 4 || !state.canvasWidth || !state.canvasHeight) {
    cornerGuideSurface.classList.add('hidden');
    return;
  }

  const screenSize = SCREEN_SIZE_PRESETS[state.screenSizePreset];
  const matrix3d = computeHomography(
    [
      { x: 0, y: 0 },
      { x: screenSize.width, y: 0 },
      { x: screenSize.width, y: screenSize.height },
      { x: 0, y: screenSize.height },
    ],
    displayPoints,
  );

  cornerGuideSurface.style.width = `${screenSize.width}px`;
  cornerGuideSurface.style.height = `${screenSize.height}px`;
  cornerGuideSurface.style.transform = `matrix3d(${matrix3d.join(',')})`;
  cornerGuideFrame.style.borderRadius = `${state.screenCornerRadius}px`;
  cornerGuideFrame.style.setProperty('--corner-radius', `${state.screenCornerRadius}px`);
  cornerGuideSurface.classList.remove('hidden');
}

function getActiveFocusPoint(displayPoints = getDisplayPoints()) {
  const selectedPoint =
    state.selectedPointIndex != null && displayPoints[state.selectedPointIndex]
      ? displayPoints[state.selectedPointIndex]
      : null;

  if (state.magnifierPinnedToPoint && selectedPoint) return selectedPoint;
  if (state.hoverPoint) return state.hoverPoint;
  return selectedPoint;
}


function renderMagnifier(displayPoints = getDisplayPoints()) {
  if (!state.showMagnifier || !state.sceneSrc || !state.canvasWidth || !state.canvasHeight) {
    sceneMagnifier.classList.add('hidden');
    return;
  }

  const focusPoint = getActiveFocusPoint(displayPoints);
  if (!focusPoint) {
    sceneMagnifier.classList.remove('hidden');
    sceneMagnifierView.style.backgroundImage = 'none';
    sceneMagnifierView.innerHTML = '';
    sceneMagnifierMeta.textContent = '移动鼠标到边缘附近，或先选中一个点。';
    return;
  }

  const pixelX = (focusPoint.x / state.canvasWidth) * sceneImage.naturalWidth;
  const pixelY = (focusPoint.y / state.canvasHeight) * sceneImage.naturalHeight;
  const label =
    state.hoverPoint
      ? `悬停位置 · X ${pixelX.toFixed(1)} / Y ${pixelY.toFixed(1)}`
      : `当前点 ${state.selectedPointIndex + 1} · X ${pixelX.toFixed(1)} / Y ${pixelY.toFixed(1)}`;

  sceneMagnifier.classList.remove('hidden');
  sceneMagnifierView.style.backgroundImage = `url("${state.sceneSrc}")`;
  sceneMagnifierView.style.backgroundSize = `${state.canvasWidth * MAGNIFIER_ZOOM}px ${state.canvasHeight * MAGNIFIER_ZOOM}px`;
  sceneMagnifierView.style.backgroundPosition = `${MAGNIFIER_SIZE / 2 - focusPoint.x * MAGNIFIER_ZOOM}px ${MAGNIFIER_SIZE / 2 - focusPoint.y * MAGNIFIER_ZOOM}px`;
  sceneMagnifierView.innerHTML = '<span class="focus-ring"></span><span class="focus-dot"></span>';
  sceneMagnifierMeta.textContent = label;
}

function findNearestPoint(displayX, displayY) {

  const displayPoints = getDisplayPoints();
  let nearestIndex = null;
  let nearestDistance = Number.POSITIVE_INFINITY;

  displayPoints.forEach((point, index) => {
    const distance = Math.hypot(point.x - displayX, point.y - displayY);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestIndex = index;
    }
  });

  return nearestDistance <= 24 ? nearestIndex : null;
}

function updatePointChips() {
  pointChips.forEach((chip, index) => {
    const hasPoint = Boolean(state.points[index]);
    chip.disabled = !hasPoint;
    chip.classList.toggle('filled', hasPoint);
    chip.classList.toggle('active', state.selectedPointIndex === index);
  });
}

function updatePointInputs() {
  const point = state.points[state.selectedPointIndex];
  const enabled = Boolean(point && sceneImage.naturalWidth && sceneImage.naturalHeight);

  pointXInput.disabled = !enabled;
  pointYInput.disabled = !enabled;
  nudgeUpBtn.disabled = !enabled;
  nudgeRightBtn.disabled = !enabled;
  nudgeDownBtn.disabled = !enabled;
  nudgeLeftBtn.disabled = !enabled;

  if (!enabled) {
    pointXInput.value = '';
    pointYInput.value = '';
    return;
  }

  pointXInput.value = String((point.x * sceneImage.naturalWidth).toFixed(1));
  pointYInput.value = String((point.y * sceneImage.naturalHeight).toFixed(1));
}

function selectPoint(index) {
  if (index == null || !state.points[index]) {
    state.selectedPointIndex = null;
    state.hoverPoint = null;
    state.magnifierPinnedToPoint = false;
  } else {
    state.selectedPointIndex = index;
    state.hoverPoint = null;
    state.magnifierPinnedToPoint = true;
  }

  updatePointChips();
  updatePointInputs();
  drawPointOverlay();
  renderMagnifier();
}



function drawPointOverlay() {
  pointsOverlay.setAttribute('viewBox', `0 0 ${state.canvasWidth} ${state.canvasHeight}`);
  pointsOverlay.setAttribute('width', String(state.canvasWidth));
  pointsOverlay.setAttribute('height', String(state.canvasHeight));

  const displayPoints = getDisplayPoints();
  const activeCrosshairPoint = state.showCrosshair ? getActiveFocusPoint(displayPoints) : null;


  const crosshair = activeCrosshairPoint
    ? `
      <line x1="0" y1="${activeCrosshairPoint.y}" x2="${state.canvasWidth}" y2="${activeCrosshairPoint.y}" stroke="#ffd166" stroke-width="1.5" stroke-dasharray="10 8" opacity="0.95"></line>
      <line x1="${activeCrosshairPoint.x}" y1="0" x2="${activeCrosshairPoint.x}" y2="${state.canvasHeight}" stroke="#ffd166" stroke-width="1.5" stroke-dasharray="10 8" opacity="0.95"></line>
      <circle cx="${activeCrosshairPoint.x}" cy="${activeCrosshairPoint.y}" r="4" fill="#ffd166"></circle>
    `
    : '';

  const circles = displayPoints
    .map((point, index) => {
      const selected = state.selectedPointIndex === index;
      const stroke = selected ? '#ffd166' : '#7c9cff';
      const ringRadius = selected ? 6 : 4.5;
      const crossSize = selected ? 10 : 8;
      return `
        <line x1="${point.x - crossSize}" y1="${point.y}" x2="${point.x + crossSize}" y2="${point.y}" stroke="${stroke}" stroke-width="1.6" opacity="0.9"></line>
        <line x1="${point.x}" y1="${point.y - crossSize}" x2="${point.x}" y2="${point.y + crossSize}" stroke="${stroke}" stroke-width="1.6" opacity="0.9"></line>
        <circle cx="${point.x}" cy="${point.y}" r="${ringRadius}" fill="rgba(15,17,21,0.18)" stroke="${stroke}" stroke-width="2"></circle>
        <circle cx="${point.x}" cy="${point.y}" r="1.8" fill="${stroke}"></circle>
        <text x="${point.x + 14}" y="${point.y - 14}" fill="#ffffff" font-size="16">${index + 1}</text>
      `;
    })
    .join('');

  const shape =
    displayPoints.length === 4
      ? `<polygon points="${displayPoints.map((point) => `${point.x},${point.y}`).join(' ')}" fill="rgba(124,156,255,0.06)" stroke="#7c9cff" stroke-width="2"></polygon>`
      : displayPoints.length > 1
        ? `<polyline points="${displayPoints.map((point) => `${point.x},${point.y}`).join(' ')}" fill="none" stroke="#7c9cff" stroke-width="2" stroke-dasharray="10 8"></polyline>`
        : '';


  pointsOverlay.innerHTML = `${crosshair}${shape}${circles}`;
}


function renderScene() {
  if (!state.sceneSrc) {
    updateJsonPreview();
    renderCornerGuide([]);
    renderMagnifier([]);
    return;
  }

  updateSceneCanvasSize();
  sceneImage.classList.remove('hidden');
  const displayPoints = getDisplayPoints();
  renderCornerGuide(displayPoints);
  drawPointOverlay();
  renderMagnifier(displayPoints);
  updatePointChips();
  updatePointInputs();
  updateJsonPreview();
}


async function handleSceneInput(event) {
  const [file] = event.target.files || [];
  if (!file) return;

  const src = await readFileAsDataUrl(file);
  state.sceneSrc = src;
  state.sceneFileName = file.name;
  state.points = [];
  state.picking = false;
  state.selectedPointIndex = null;
  state.hoverPoint = null;
  state.magnifierPinnedToPoint = false;
  sceneImage.onload = renderScene;
  sceneImage.src = src;
  setStatus('场景图已加载。点“开始点四个角”，按 左上 → 右上 → 右下 → 左下 点击屏幕内角；完成后可开启圆角参考。');
}


function pushPoint(normalizedX, normalizedY) {
  state.points.push({
    x: Number(clamp(normalizedX, 0, 1).toFixed(6)),
    y: Number(clamp(normalizedY, 0, 1).toFixed(6)),
  });
  state.selectedPointIndex = state.points.length - 1;
  state.hoverPoint = null;
  state.magnifierPinnedToPoint = true;

  if (state.points.length === 4) {

    state.picking = false;
    setStatus('四个角已记录完成。可开启圆角参考，对照原图拖动圆角数值，再继续微调或下载 JSON。');
  } else {
    setStatus(`已记录第 ${state.points.length} 个点。下一点：${POINT_LABELS[state.points.length]}`);
  }

  renderScene();
}

function updateSelectedPointFromPixels(pixelX, pixelY) {
  if (state.selectedPointIndex == null || !sceneImage.naturalWidth || !sceneImage.naturalHeight) return;

  state.points[state.selectedPointIndex] = {
    x: Number(clamp(pixelX / sceneImage.naturalWidth, 0, 1).toFixed(6)),
    y: Number(clamp(pixelY / sceneImage.naturalHeight, 0, 1).toFixed(6)),
  };
  state.hoverPoint = null;
  state.magnifierPinnedToPoint = true;

  renderScene();
  renderMagnifier();
}


function nudgeSelectedPoint(deltaX, deltaY) {
  if (state.selectedPointIndex == null || !sceneImage.naturalWidth || !sceneImage.naturalHeight) return;

  const point = state.points[state.selectedPointIndex];
  const pixelX = point.x * sceneImage.naturalWidth + deltaX;
  const pixelY = point.y * sceneImage.naturalHeight + deltaY;
  updateSelectedPointFromPixels(pixelX, pixelY);
  renderMagnifier();
  setStatus(`已微调 ${state.selectedPointIndex + 1} 号点。`);
}


sceneCanvas.addEventListener('click', (event) => {
  if (!state.sceneSrc) return;

  const rect = sceneCanvas.getBoundingClientRect();
  const displayX = event.clientX - rect.left;
  const displayY = event.clientY - rect.top;

  if (state.picking && state.points.length < 4) {
    pushPoint(displayX / rect.width, displayY / rect.height);
    return;
  }

  const nearestIndex = findNearestPoint(displayX, displayY);
  if (nearestIndex != null) {
    selectPoint(nearestIndex);
    setStatus(`已选中第 ${nearestIndex + 1} 个点，可微调。`);
  }
});

sceneCanvas.addEventListener('mousemove', (event) => {
  if (!state.sceneSrc || (!state.showCrosshair && !state.showMagnifier)) return;

  const rect = sceneCanvas.getBoundingClientRect();
  state.hoverPoint = {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
  state.magnifierPinnedToPoint = false;
  drawPointOverlay();
  renderMagnifier();
});

sceneCanvas.addEventListener('mouseleave', () => {
  if (!state.showCrosshair && !state.showMagnifier) return;

  state.hoverPoint = null;
  state.magnifierPinnedToPoint = state.selectedPointIndex != null;
  drawPointOverlay();
  renderMagnifier();
});




pickPointsBtn.addEventListener('click', () => {
  if (!state.sceneSrc) {
    setStatus('先上传场景图 PNG。');
    return;
  }

  state.points = [];
  state.picking = true;
  state.selectedPointIndex = null;
  state.hoverPoint = null;
  state.magnifierPinnedToPoint = false;
  renderScene();
  setStatus('开始点位：请按 左上 → 右上 → 右下 → 左下 点击屏幕内角。');
});


undoPointBtn.addEventListener('click', () => {
  if (!state.points.length) {
    setStatus('当前没有可撤销的点。');
    return;
  }

  state.points.pop();
  state.picking = true;
  state.selectedPointIndex = state.points.length ? state.points.length - 1 : null;
  state.hoverPoint = null;
  state.magnifierPinnedToPoint = state.selectedPointIndex != null;
  setStatus(`已撤销。下一点：${POINT_LABELS[state.points.length]}`);
  renderScene();
});

resetPointsBtn.addEventListener('click', () => {
  state.points = [];
  state.picking = false;
  state.selectedPointIndex = null;
  state.hoverPoint = null;
  state.magnifierPinnedToPoint = false;
  renderScene();
  setStatus('点位已清空。');
});


showCrosshairBtn.addEventListener('click', () => {
  state.showCrosshair = !state.showCrosshair;
  state.hoverPoint = null;
  state.magnifierPinnedToPoint = state.selectedPointIndex != null;
  showCrosshairBtn.textContent = state.showCrosshair ? '隐藏辅助十字线' : '显示辅助十字线';
  drawPointOverlay();
  renderMagnifier();
});

showMagnifierBtn.addEventListener('click', () => {
  state.showMagnifier = !state.showMagnifier;
  state.hoverPoint = null;
  state.magnifierPinnedToPoint = state.selectedPointIndex != null;
  showMagnifierBtn.textContent = state.showMagnifier ? '关闭放大镜' : '开启放大镜';
  renderMagnifier();
});

showCornerGuideBtn.addEventListener('click', () => {
  if (!state.sceneSrc) {
    setStatus('先上传场景图 PNG。');
    return;
  }

  if (state.points.length !== 4) {
    setStatus('先完成四个角点位，再开启圆角参考。');
    return;
  }

  state.showCornerGuide = !state.showCornerGuide;
  showCornerGuideBtn.textContent = state.showCornerGuide ? '隐藏圆角参考' : '显示圆角参考';
  renderCornerGuide();
  setStatus(
    state.showCornerGuide
      ? `圆角参考已开启。拖动“屏幕圆角”对照原图四角，当前 ${state.screenCornerRadius}px。`
      : '圆角参考已关闭。',
  );
});


sceneInput.addEventListener('change', handleSceneInput);



canvasZoomRange.addEventListener('input', (event) => {
  state.canvasZoom = Number(event.target.value);
  updateRangeText();
  renderScene();
});

cornerRadiusRange.addEventListener('input', (event) => {
  state.screenCornerRadius = Number(event.target.value);
  updateRangeText();
  renderScene();
  if (state.showCornerGuide && state.points.length === 4) {
    setStatus(`圆角参考对照中：当前 ${state.screenCornerRadius}px。`);
  }
});

screenPreset.addEventListener('change', (event) => {
  state.screenSizePreset = event.target.value;
  renderScene();
});


pointChips.forEach((chip) => {
  chip.addEventListener('click', () => {
    selectPoint(Number(chip.dataset.pointIndex));
  });
});

pointXInput.addEventListener('change', () => {
  const y = Number(pointYInput.value || 0);
  updateSelectedPointFromPixels(Number(pointXInput.value || 0), y);
});

pointYInput.addEventListener('change', () => {
  const x = Number(pointXInput.value || 0);
  updateSelectedPointFromPixels(x, Number(pointYInput.value || 0));
});

nudgeUpBtn.addEventListener('click', () => nudgeSelectedPoint(0, -getNudgeStep()));
nudgeRightBtn.addEventListener('click', () => nudgeSelectedPoint(getNudgeStep(), 0));
nudgeDownBtn.addEventListener('click', () => nudgeSelectedPoint(0, getNudgeStep()));
nudgeLeftBtn.addEventListener('click', () => nudgeSelectedPoint(-getNudgeStep(), 0));

document.addEventListener('keydown', (event) => {
  if (state.selectedPointIndex == null) return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;

  const baseStep = event.shiftKey ? getNudgeStep() * 5 : getNudgeStep();

  if (event.key === 'ArrowUp') {
    event.preventDefault();
    nudgeSelectedPoint(0, -baseStep);
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    nudgeSelectedPoint(baseStep, 0);
  } else if (event.key === 'ArrowDown') {
    event.preventDefault();
    nudgeSelectedPoint(0, baseStep);
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault();
    nudgeSelectedPoint(-baseStep, 0);
  }
});

copyJsonBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(jsonPreview.value);
    setStatus('JSON 已复制。');
  } catch (error) {
    setStatus('复制失败，请手动复制。');
  }
});

downloadJsonBtn.addEventListener('click', () => {
  const blob = new Blob([jsonPreview.value], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${slugifyFileName(state.sceneFileName || 'screen-points')}.json`;
  link.click();
  URL.revokeObjectURL(url);
  setStatus('JSON 已下载。');
});

window.addEventListener('resize', renderScene);

updateRangeText();
updatePointChips();
updatePointInputs();
updateJsonPreview();
