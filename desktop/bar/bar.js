const $ = (id) => document.getElementById(id);
const HINTS = {
  login: "Press the Get Started button and log in to Spotify. HarmonyStream does the rest.",
  exporting: "Exporting your playlists. Keep this window open; a big library takes a few minutes.",
  press: "Press Export All to continue. If that doesn't work, close this window and use your browser.",
};
window.bar.onState((s) => {
  const u = new URL(s.address);
  const spotify = u.hostname !== "exportify.app";
  $("host").textContent = u.origin;
  $("path").textContent = u.pathname;
  $("hint").textContent = s.problem || (spotify ? "This is Spotify's own page. HarmonyStream doesn't read what you type here." : HINTS[s.hint] || "exportify.app is a third-party service that exports your playlists.");
  $("hint").className = s.problem ? "problem" : "";
  $("progress").hidden = !s.loading;
  $("receiving").hidden = !s.receiving;
});
