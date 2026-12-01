// YouTube IFrame API（https://www.youtube.com/iframe_api）を page.route で差し替える偽物
// window.__yt：{ calls: 呼ばれた操作, speed: 時間の進み方の倍率, errors: {動画ID: エラー番号}, durations: {動画ID: 秒}, players: [] }
exports.init = function (opt) {
  window.__yt = Object.assign({ calls: [], speed: 1, errors: {}, durations: {}, players: [], loads: 0 }, opt || {});
};
exports.source = `
(function(){
  const Y = window.__yt || (window.__yt = { calls: [], speed: 1, errors: {}, durations: {}, players: [], loads: 0 });
  Y.loads++;
  class Player {
    constructor(el, o){
      const host = typeof el === 'string' ? document.getElementById(el) : el;
      const f = document.createElement('iframe');
      if (host.id) f.id = host.id;
      f.setAttribute('data-yt', o.videoId); f.title = 'YouTube video player';
      f.style.cssText = 'width:100%;height:100%;border:0;background:#123';
      host.replaceWith(f);
      this.f = f; this.o = o; this.id = o.videoId; this.t = (o.playerVars && o.playerVars.start) || 0; this.r = 1; this.st = -1;
      this.d = Y.durations[o.videoId] || 12;
      Y.players.push(this); Y.calls.push(['new', o.videoId]);
      this.iv = setInterval(() => { if (this.st === 1) { this.t += 0.02 * this.r * Y.speed; if (this.t >= this.d) { this.t = this.d; this.st = 0; } } }, 20);
      setTimeout(() => {
        o.events && o.events.onReady && o.events.onReady({ target: this });
        const err = Y.errors[o.videoId];
        if (err) setTimeout(() => o.events && o.events.onError && o.events.onError({ target: this, data: err }), 10);
      }, 30);
    }
    playVideo(){ this.st = 1; Y.calls.push(['play', this.id]); }
    pauseVideo(){ if (this.st === 1) this.st = 2; Y.calls.push(['pause', this.id]); }
    seekTo(t){ this.t = Math.max(0, Math.min(+t, this.d)); Y.calls.push(['seek', Math.round(+t * 1000) / 1000]); }
    getCurrentTime(){ return this.t; }
    getDuration(){ return this.d; }
    setPlaybackRate(r){ this.r = r; Y.calls.push(['rate', r]); }
    getPlayerState(){ return this.st; }
    destroy(){ clearInterval(this.iv); this.f.remove(); Y.calls.push(['destroy', this.id]); }
  }
  window.YT = { Player, PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2 } };
  setTimeout(() => { if (typeof window.onYouTubeIframeAPIReady === 'function') window.onYouTubeIframeAPIReady(); }, 0);
})();`;
