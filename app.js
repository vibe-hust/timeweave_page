'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const hero = $('hero-video');
  let scenes = [], selected = null, comparison = null, heroRate = 1;
  const defaultRateFor = () => 1;
  function syncSpeedButtons(containerId, rate) {
    document.querySelectorAll('#' + containerId + ' .speed-btn').forEach(btn => {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.speed) === rate));
    });
  }
  function setHeroRate(rate) {
    heroRate = rate;
    hero.defaultPlaybackRate = rate;
    hero.playbackRate = rate;
    syncSpeedButtons('hero-speed', rate);
  }
  const timestamp = n => {
    const t = Math.max(0, n || 0);
    return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(Math.floor(t % 60)).padStart(2, '0');
  };
  function renderCues(container, scene, time) {
    if (!scene) return;
    const t = Math.min(Math.max(0, time), scene.duration - 0.001);
    const active = scene.events.filter(e => e.start <= t && t < e.end);
    const key = JSON.stringify([scene.id, active]);
    if (container.dataset.key === key) return;
    container.dataset.key = key;
    container.replaceChildren();
    active.forEach(event => {
      const cue = el('div', undefined, 'cue');
      cue.append(el('span', event.start + '–' + event.end + ' s', 'cue-time'), el('p', event.text));
      container.append(cue);
    });
    if (!active.length) container.append(el('p', 'No event interval is active. The scene and participant descriptions remain in effect.', 'prompt-note'));
  }
  function ready(video, predicate, signal) {
    if (signal?.aborted) return Promise.reject(new DOMException('Cancelled', 'AbortError'));
    if (video.error) return Promise.reject(new Error('The video could not be loaded.'));
    if (predicate()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const events = ['loadedmetadata', 'loadeddata', 'canplay', 'seeked', 'progress', 'timeupdate'];
      const finish = error => {
        clearTimeout(timer);
        events.forEach(event => video.removeEventListener(event, check));
        video.removeEventListener('error', fail);
        signal?.removeEventListener('abort', abort);
        error ? reject(error) : resolve();
      };
      const check = () => { if (predicate()) finish(); };
      const fail = () => finish(new Error('The video could not be loaded.'));
      const abort = () => finish(new DOMException('Cancelled', 'AbortError'));
      const timer = setTimeout(() => finish(new Error('Loading took too long. Please try again.')), 45000);
      events.forEach(event => video.addEventListener(event, check));
      video.addEventListener('error', fail);
      signal?.addEventListener('abort', abort, {once: true});
    });
  }
  function paintHero() {
    if (!selected) return;
    const t = Math.min(hero.currentTime || 0, selected.duration);
    if (hero.currentTime >= selected.duration && !hero.paused) hero.pause();
    $('hero-clock').textContent = timestamp(t) + ' / ' + timestamp(selected.duration);
    renderCues($('hero-cues'), selected, t);
    document.querySelectorAll('#hero-timeline .interval').forEach(button => {
      const active = Number(button.dataset.start) <= t && t < Number(button.dataset.end);
      button.classList.toggle('active', active);
      button.setAttribute('aria-current', active ? 'true' : 'false');
    });
  }
  function chooseScene(scene) {
    selected = scene;
    hero.pause();
    setHeroRate(defaultRateFor(scene));
    hero.src = scene.video;
    hero.setAttribute('aria-label', 'Our generated video: ' + scene.title);
    hero.load();
    $('hero-direct').href = scene.video;
    $('hero-error').hidden = true;
    $('scene-name').textContent = scene.title;
    if ($('scene-duration')) $('scene-duration').textContent = scene.duration + ' s · continuous generation';
    if ($('hero-time-axis')) {
      const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => el('span', Number((scene.duration * f).toFixed(1)) + ' s'));
      $('hero-time-axis').replaceChildren(...ticks);
    }
    $('scene-description').textContent = scene.scene;
    $('scene-actors').replaceChildren(...scene.actors.map(actor => el('p', actor.text)));
    $('compare-scene').value = scene.id;
    document.querySelectorAll('.scene-pick').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.scene === scene.id)));
    const tracks = [];
    scene.events.forEach((event, index) => {
      const subjects = Array.isArray(event.subjects) && event.subjects.length ? event.subjects : [event.subject];
      subjects.forEach(subject => {
        let track = tracks.find(row => row.subject === subject && row.end <= event.start);
        if (!track) { track = {subject, end: 0, events: []}; tracks.push(track); }
        track.end = event.end;
        track.events.push({...event, index});
      });
    });
    tracks.sort((a, b) => {
      const na = Number(a.subject), nb = Number(b.subject);
      if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
      return String(a.subject).localeCompare(String(b.subject));
    });
    $('hero-timeline').replaceChildren();
    tracks.forEach(track => {
      const row = el('div', undefined, 'timeline-track');
      row.setAttribute('aria-label', 'Subject ' + track.subject + ' event timeline');
      track.events.forEach(event => {
        const button = el('button', String(event.index + 1).padStart(2, '0'), 'interval');
        button.type = 'button';
        button.style.left = event.start / scene.duration * 100 + '%';
        button.style.width = (event.end - event.start) / scene.duration * 100 + '%';
        button.dataset.start = event.start;
        button.dataset.end = event.end;
        button.title = event.start + '–' + event.end + ' s: ' + event.text;
        button.setAttribute('aria-label', 'Seek to ' + event.start + ' seconds: ' + event.text);
        button.addEventListener('click', async () => {
          try {
            await ready(hero, () => hero.readyState >= 1);
            if (selected === scene) { hero.currentTime = event.start; paintHero(); }
          } catch { if (selected === scene) $('hero-error').hidden = false; }
        });
        row.append(button);
      });
      $('hero-timeline').append(row);
    });
    comparison?.setScene(scene);
    paintHero();
  }
  class SynchronizedComparison {
    constructor() {
      this.allVideos = [...document.querySelectorAll('.comparison-card video')];
      this.videos = [...this.allVideos];
      this.grid = document.querySelector('.comparison-grid');
      this.playing = false;
      this.busy = false;
      this.time = 0;
      this.frame = 0;
      this.scrubbing = false;
      this.controller = null;
      this.rate = 1;
      $('compare-play').addEventListener('click', () => this.playing ? this.pause() : this.position(this.time >= this.scene.duration - 0.07 ? 0 : this.time, true));
      $('compare-restart').addEventListener('click', () => this.position(0, true));
      document.querySelectorAll('#compare-speed .speed-btn').forEach(btn => {
        btn.addEventListener('click', () => this.setRate(Number(btn.dataset.speed)));
      });
      $('compare-progress').addEventListener('input', event => {
        if (!this.scrubbing) {
          this.resumeAfterSeek = this.playing;
          this.cancel();
          this.scrubbing = true;
        }
        this.paint(Number(event.target.value));
      });
      $('compare-progress').addEventListener('change', event => {
        this.scrubbing = false;
        this.position(Number(event.target.value), this.resumeAfterSeek);
      });
      this.allVideos.forEach(video => {
        video.addEventListener('waiting', () => {
          if (this.playing && !this.busy && this.videos.includes(video) && this.videos[0]) this.position(this.videos[0].currentTime, true);
        });
        video.addEventListener('ended', () => {
          if (this.playing && this.videos.includes(video)) { this.pause(); this.paint(this.scene.duration); }
        });
        video.addEventListener('error', () => {
          if (!video.getAttribute('src') || !this.videos.includes(video)) return;
          this.pause();
          $('compare-status').textContent = video.dataset.method + ' could not load. Press play to retry.';
        });
        video.closest('figure').querySelector('.fullscreen').addEventListener('click', () => {
          const request = video.requestFullscreen?.() || video.webkitEnterFullscreen?.();
          request?.catch?.(() => {});
        });
      });
      document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); });
    }
    halt() {
      this.playing = false;
      cancelAnimationFrame(this.frame);
      this.allVideos.forEach(video => video.pause());
    }
    cancel() {
      this.controller?.abort();
      this.controller = null;
      this.busy = false;
      this.halt();
    }
    pause() {
      this.cancel();
      if (this.scene && this.videos[0]) this.paint(this.videos[0].currentTime || 0);
    }
    statusText() {
      const who = this.videos.length === 2 ? 'Both videos' : 'All four videos';
      const pace = this.rate === 1 ? 'at normal speed.' : 'at ' + this.rate + '× speed.';
      return who + ' use the same clock and play ' + pace;
    }
    setRate(rate) {
      this.rate = rate;
      this.allVideos.forEach(video => {
        video.defaultPlaybackRate = rate;
        video.playbackRate = rate;
      });
      syncSpeedButtons('compare-speed', rate);
      if (this.scene && !this.busy) $('compare-status').textContent = this.statusText();
    }
    setScene(scene) {
      this.cancel();
      this.scene = scene;
      this.scrubbing = false;
      this.rate = defaultRateFor(scene);
      this.allVideos.forEach(video => {
        const src = scene.videos?.[video.dataset.key];
        const card = video.closest('figure');
        video.removeAttribute('src');
        video.defaultPlaybackRate = this.rate;
        video.playbackRate = this.rate;
        if (src) {
          card.hidden = false;
          video.dataset.src = src;
          video.setAttribute('aria-label', video.dataset.method + ': ' + scene.title);
        } else {
          card.hidden = true;
          delete video.dataset.src;
        }
        video.load();
      });
      this.videos = this.allVideos.filter(video => !video.closest('figure').hidden);
      this.grid?.classList.toggle('two-up', this.videos.length === 2);
      $('comparison-scenario').textContent = scene.title;
      $('compare-progress').max = String(scene.duration);
      this.setRate(this.rate);
      this.paint(0);
    }
    async position(time, play) {
      this.cancel();
      const controller = new AbortController();
      this.controller = controller;
      const {signal} = controller;
      const target = Math.max(0, Math.min(this.scene.duration - 1 / 16, time || 0));
      this.busy = true;
      this.paint(target);
      hero.pause();
      $('compare-status').textContent = this.videos.length === 2
        ? 'Loading and synchronizing both videos…'
        : 'Loading and synchronizing all four videos…';
      try {
        this.videos.forEach(video => {
          if (!video.getAttribute('src') || video.error) {
            video.defaultPlaybackRate = this.rate;
            video.src = video.dataset.src;
            video.load();
          }
        });
        await Promise.all(this.videos.map(video => ready(video, () => video.readyState >= 1, signal)));
        if (signal.aborted) return;
        this.videos.forEach(video => {
          video.defaultPlaybackRate = this.rate;
          video.playbackRate = this.rate;
          if (Math.abs(video.currentTime - target) > 0.003) video.currentTime = target;
        });
        await Promise.all(this.videos.map(video => ready(video, () => !video.seeking && video.readyState >= 3 && Math.abs(video.currentTime - target) < 0.07, signal)));
        if (signal.aborted) return;
        if (play) {
          await Promise.all(this.videos.map(video => video.play()));
          if (signal.aborted) return;
          this.playing = true;
        }
        this.busy = false;
        this.paint(target);
        $('compare-status').textContent = this.statusText();
        if (this.playing) this.tick();
      } catch (error) {
        if (signal.aborted) return;
        this.pause();
        $('compare-status').textContent = error.message + ' Press play to retry.';
      }
    }
    tick() {
      if (!this.playing) return;
      const time = this.videos[0].currentTime;
      this.paint(time);
      if (time >= this.scene.duration - 0.02) {
        this.pause();
        this.paint(this.scene.duration);
        $('compare-status').textContent = 'Playback complete. Replay, or seek to inspect an interval.';
        return;
      }
      if (this.videos.some(video => Math.abs(video.currentTime - time) > 0.22 * Math.max(1, this.rate))) { this.position(time, true); return; }
      this.frame = requestAnimationFrame(() => this.tick());
    }
    paint(time) {
      if (!this.scene) return;
      this.time = Math.min(this.scene.duration, Math.max(0, time || 0));
      $('compare-clock').textContent = timestamp(this.time) + ' / ' + timestamp(this.scene.duration);
      if (!this.scrubbing) $('compare-progress').value = String(this.time);
      $('compare-play').disabled = this.busy;
      $('compare-restart').disabled = this.busy;
      $('compare-play').textContent = this.busy ? 'Synchronizing…' : this.playing ? 'Ⅱ Pause all' : (this.videos.length === 2 ? '▷ Play both' : '▷ Play all four');
      renderCues($('compare-cues'), this.scene, this.time);
    }
  }
  document.querySelectorAll('#hero-speed .speed-btn').forEach(btn => {
    btn.addEventListener('click', () => setHeroRate(Number(btn.dataset.speed)));
  });
  hero.addEventListener('loadedmetadata', () => { hero.playbackRate = heroRate; });
  hero.addEventListener('timeupdate', paintHero);
  hero.addEventListener('seeked', paintHero);
  hero.addEventListener('play', () => { hero.playbackRate = heroRate; comparison?.pause(); });
  hero.addEventListener('ratechange', () => {
    if (hero.playbackRate && hero.playbackRate !== heroRate) {
      heroRate = hero.playbackRate;
      hero.defaultPlaybackRate = heroRate;
      syncSpeedButtons('hero-speed', heroRate);
    }
  });
  hero.addEventListener('error', () => { $('hero-error').hidden = false; });
  $('compare-scene').addEventListener('change', event => {
    const scene = scenes.find(item => item.id === event.target.value);
    if (scene) chooseScene(scene);
  });
  fetch('scenes.json?v=20261207', {cache: 'no-cache'}).then(response => {
    if (!response.ok) throw new Error('Unable to load prompts');
    return response.json();
  }).then(data => {
    scenes = data.scenes;
    scenes.forEach((scene, index) => {
      const button = el('button', undefined, scene.featured ? 'scene-pick featured' : 'scene-pick');
      button.type = 'button';
      button.dataset.scene = scene.id;
      button.setAttribute('aria-pressed', 'false');
      button.setAttribute('aria-label', 'Show scene: ' + scene.title);
      button.append(el('span', String(index + 1).padStart(2, '0'), 'scene-number'), el('span', scene.title, 'scene-title'), el('span', scene.duration + ' s · ' + scene.events.length + ' events', 'scene-meta'));
      button.addEventListener('click', () => chooseScene(scene));
      $('scene-picker').append(button);
      const option = el('option', String(index + 1).padStart(2, '0') + ' / ' + scene.title);
      option.value = scene.id;
      $('compare-scene').append(option);
    });
    comparison = new SynchronizedComparison();
    chooseScene(scenes[0]);
  }).catch(() => {
    $('hero-cues').textContent = 'The prompt timeline could not load. Please refresh the page. The video remains available above.';
    $('compare-status').textContent = 'Please refresh to load the comparison controls.';
  });
})();
