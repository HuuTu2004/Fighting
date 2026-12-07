let landmarker;

self.onmessage = async ({ data }) => {
  if (data.type === 'start') {
    try {
      const { FilesetResolver, PoseLandmarker } = await import('/vision/vision_bundle.mjs');
      const files = await FilesetResolver.forVisionTasks('/vision');
      landmarker = await PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: '/vision/pose_landmarker_lite.task' },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.55,
        minPosePresenceConfidence: 0.55,
        minTrackingConfidence: 0.55,
      });
      self.postMessage({ type: 'ready' });
    } catch (error) {
      self.postMessage({ type: 'error', message: String(error) });
    }
    return;
  }

  const { frame, time } = data;
  try {
    const start = performance.now();
    const pose = landmarker.detectForVideo(frame, time);
    self.postMessage({
      type: 'pose',
      points: pose.landmarks[0] ?? null,
      world: pose.worldLandmarks[0] ?? null,
      frameAt: time,
      ms: performance.now() - start,
    });
  } catch (error) {
    self.postMessage({ type: 'error', message: String(error) });
  } finally {
    frame.close();
  }
};
