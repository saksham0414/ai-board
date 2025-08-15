// script.js - Air Writing with MediaPipe Hands
const video = document.getElementById('video');
const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d', { willReadFrequently: false });
let W = 0, H = 0;

function fitCanvas(){
  W = canvas.width = window.innerWidth;
  H = canvas.height = window.innerHeight;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

// Tool state
let mode = 'pen'; // 'pen' or 'eraser'
let colorPicker = document.getElementById('color');
let sizePicker = document.getElementById('size');
let penBtn = document.getElementById('penBtn');
let eraserBtn = document.getElementById('eraserBtn');
let undoBtn = document.getElementById('undoBtn');
let clearBtn = document.getElementById('clearBtn');
let statusSpan = document.getElementById('status');

penBtn.onclick = () => { mode='pen'; updateStatus(); };
eraserBtn.onclick = () => { mode='eraser'; updateStatus(); };
undoBtn.onclick = () => { strokes.pop(); redrawAll(); };
clearBtn.onclick = () => { strokes=[]; redrawAll(); };

function updateStatus(){ statusSpan.textContent = `Status: ${mode}`; }

// strokes storage
let strokes = []; // each stroke: {mode, color, size, points: [{x,y}], smooth:false}
let current = null;

// smoothing helper - simple linear interpolation for stability
function smoothPoint(last, cur, alpha=0.35){
  return { x: last.x*(1-alpha) + cur.x*alpha, y: last.y*(1-alpha) + cur.y*alpha };
}

// drawing functions
function redrawAll(){
  // clear canvas but keep transparent so video shows through
  ctx.clearRect(0,0,W,H);
  ctx.lineCap = 'round';
  for(const s of strokes){
    if(s.mode === 'eraser'){
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = s.color;
    }
    ctx.lineWidth = s.size;
    ctx.beginPath();
    for(let i=0;i<s.points.length;i++){
      const p = s.points[i];
      if(i===0) ctx.moveTo(p.x,p.y);
      else ctx.lineTo(p.x,p.y);
    }
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
}

// MediaPipe setup
const hands = new Hands({
  locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
});
hands.setOptions({
  maxNumHands: 2,
  modelComplexity: 1,
  minDetectionConfidence: 0.7,
  minTrackingConfidence: 0.6
});

hands.onResults(onHands);

const camera = new Camera(video, {
  onFrame: async () => { await hands.send({image: video}); },
  width: 1280,
  height: 720
});
camera.start();

// pinch detection helpers
function pinchDistance(landmarks){
  const ix = landmarks[8].x, iy = landmarks[8].y;
  const tx = landmarks[4].x, ty = landmarks[4].y;
  const dx = ix - tx, dy = iy - ty;
  return Math.sqrt(dx*dx + dy*dy);
}

let lastSingleHandPoint = null;
let lastTime = performance.now();

function onHands(results){
  // We use mirrored coordinates (video mirrored), so flip x when mapping to canvas
  // Clear preview overlay (we manage strokes on separate canvas)
  // Determine if one-hand pinch or both-hands pinch
  let handsDetected = results.multiHandLandmarks ? results.multiHandLandmarks.length : 0;
  let singlePinch = false;
  let bothPinch = false;
  let drawPoint = null;
  if(handsDetected === 1){
    const lm = results.multiHandLandmarks[0];
    const dist = pinchDistance(lm);
    // threshold empirically ~0.06 - tweakable
    if(dist < 0.06){
      singlePinch = true;
      const tip = lm[8];
      drawPoint = { x: (1 - tip.x) * W, y: tip.y * H }; // mirror x
    }
  } else if(handsDetected === 2){
    // check both hands pinch
    const lm1 = results.multiHandLandmarks[0];
    const lm2 = results.multiHandLandmarks[1];
    const d1 = pinchDistance(lm1);
    const d2 = pinchDistance(lm2);
    if(d1 < 0.07 && d2 < 0.07){
      bothPinch = true;
      // average point between index tips
      const t1 = lm1[8], t2 = lm2[8];
      drawPoint = { x: (1 - ((t1.x + t2.x)/2)) * W, y: ((t1.y + t2.y)/2) * H };
    } else if(d1 < 0.06){
      singlePinch = true;
      const tip = lm1[8];
      drawPoint = { x: (1 - tip.x) * W, y: tip.y * H };
    } else if(d2 < 0.06){
      singlePinch = true;
      const tip = lm2[8];
      drawPoint = { x: (1 - tip.x) * W, y: tip.y * H };
    }
  }

  // decide mode based on gestures: bothPinch -> eraser, singlePinch -> pen (unless toolbar mode set to eraser)
  if(bothPinch){
    // force eraser while both pinching
    handleDrawing(drawPoint, true);
    updateStatusForce('eraser (two-hand)');
  } else if(singlePinch){
    handleDrawing(drawPoint, false);
    updateStatusForce('drawing');
  } else {
    // no pinch - finish current stroke
    if(current){
      strokes.push(current);
      current = null;
    }
    updateStatus();
  }
  // internal redraw already done inside handleDrawing
}

function updateStatusForce(text){
  statusSpan.textContent = 'Status: ' + text;
}

function handleDrawing(point, forceEraser=false){
  if(!point) return;
  // smoothing
  if(!lastSingleHandPoint){
    lastSingleHandPoint = point;
  } else {
    lastSingleHandPoint = smoothPoint(lastSingleHandPoint, point, 0.45);
  }
  const p = lastSingleHandPoint;

  const activeMode = forceEraser ? 'eraser' : mode;
  const strokeSize = parseInt(sizePicker.value,10);
  const strokeColor = colorPicker.value;

  if(!current){
    current = { mode: activeMode, color: strokeColor, size: strokeSize, points: [] };
    // start with last point twice for smoother start
    current.points.push({x:p.x, y:p.y});
  }
  // push smoothed point
  current.points.push({x:p.x, y:p.y});

  // temporary draw to canvas for immediate feedback by redrawing all strokes + current
  redrawAll();
  // draw current stroke on top
  if(current){
    if(current.mode === 'eraser'){
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = current.color;
    }
    ctx.lineWidth = current.size;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for(let i=0;i<current.points.length;i++){
      const pt = current.points[i];
      if(i===0) ctx.moveTo(pt.x,pt.y);
      else ctx.lineTo(pt.x,pt.y);
    }
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  }
}

// small helper
function smoothPoint(last, cur, alpha=0.35){
  return { x: last.x*(1-alpha) + cur.x*alpha, y: last.y*(1-alpha) + cur.y*alpha };
}

// ensure finishing stroke on page exit
window.addEventListener('beforeunload', ()=>{
  if(current){ strokes.push(current); current=null; }
});

// Start camera (MediaPipe Camera handles getUserMedia)
camera.start();

// expose undo/clear in toolbar (already wired earlier)
