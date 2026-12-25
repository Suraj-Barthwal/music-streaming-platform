/**
 * Starting the computer's sound takes the browser most of a second the first time.
 * A moment of silence at launch gets that over with before the first song.
 */
const silence = () => {
  const rate = 8000;
  const samples = rate / 4;
  const view = new DataView(new ArrayBuffer(44 + samples));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // one channel
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, "data");
  view.setUint32(40, samples, true);
  for (let i = 0; i < samples; i++) view.setUint8(44 + i, 128); // the middle of 8-bit sound is silence
  return URL.createObjectURL(new Blob([view], { type: "audio/wav" }));
};

export function warmAudio() {
  const src = silence();
  const a = new Audio(src);
  a.onended = () => URL.revokeObjectURL(src);
  // Browsers refuse sound before the first click or key press; the desktop app does not.
  a.play().catch(() => {
    const again = () => {
      window.removeEventListener("pointerdown", again);
      window.removeEventListener("keydown", again);
      void a.play().catch(() => {});
    };
    window.addEventListener("pointerdown", again);
    window.addEventListener("keydown", again);
  });
}
