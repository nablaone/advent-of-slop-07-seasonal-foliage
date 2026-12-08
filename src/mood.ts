// Reads the face from the camera and turns it into a mood: +1 happy, -1 sad, 0 neutral.
// Everything runs in the browser. No frame leaves the device.
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm';
const MODEL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

export interface Mood {
  happy: number; // 0..1
  sad: number; // 0..1
  face: boolean;
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));

export async function startMood(video: HTMLVideoElement, onMood: (m: Mood) => void): Promise<void> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: 640, height: 480 },
    audio: false,
  });
  video.srcObject = stream;
  await video.play();

  const fileset = await FilesetResolver.forVisionTasks(WASM);
  const landmarker = await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL, delegate: 'GPU' },
    runningMode: 'VIDEO',
    numFaces: 1,
    outputFaceBlendshapes: true,
  });

  // Neutral baseline: faces differ, so the resting face is learned and subtracted.
  let baseSmile = 0;
  let baseSad = 0;
  let samples = 0;
  let lastTime = -1;

  const tick = () => {
    if (video.readyState >= 2 && video.currentTime !== lastTime) {
      lastTime = video.currentTime;
      const res = landmarker.detectForVideo(video, performance.now());
      const shapes = res.faceBlendshapes[0]?.categories;
      if (!shapes) {
        onMood({ happy: 0, sad: 0, face: false });
      } else {
        const s = (name: string) => shapes.find((c) => c.categoryName === name)?.score ?? 0;
        const smile = (s('mouthSmileLeft') + s('mouthSmileRight')) / 2;
        const sadRaw =
          (s('mouthFrownLeft') + s('mouthFrownRight')) / 2 +
          0.5 * s('browInnerUp') +
          0.3 * ((s('mouthPressLeft') + s('mouthPressRight')) / 2) +
          0.3 * s('mouthShrugLower');

        if (samples < 30) {
          // First second or so: assume a resting face.
          baseSmile += (smile - baseSmile) / (samples + 1);
          baseSad += (sadRaw - baseSad) / (samples + 1);
          samples++;
        } else if (smile - baseSmile < 0.1 && sadRaw - baseSad < 0.06) {
          // Keep adapting slowly while the face is calm.
          baseSmile += (smile - baseSmile) * 0.005;
          baseSad += (sadRaw - baseSad) * 0.005;
        }
        const happy = clamp((smile - baseSmile - 0.12) / 0.35);
        const sad = happy > 0.2 ? 0 : clamp((sadRaw - baseSad - 0.05) / 0.2);
        onMood({ happy, sad, face: true });
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
