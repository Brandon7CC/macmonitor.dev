/**
 * site.js
 * macmonitor.dev
 *
 * Progressive enhancement for the home page: copy buttons, the capture
 * tabs, the looping clips, the full size view of each capture, and the
 * current-section marker in the navigation. The page reads fine without
 * any of it: every clip has a still poster, and every capture is an image.
 *
 * Author: Brandon Dalton
 */

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Runs a DOM change inside a view transition where the browser has them.
 *
 * - Parameter update: The function that changes the DOM.
 */
function withTransition(update) {
  if (document.startViewTransition && !prefersReducedMotion()) document.startViewTransition(update);
  else update();
}

/** A field with a command and a button that copies it. */
class CopyField {
  /** - Parameter root: An element with `data-copy`. */
  constructor(root) {
    this.text = root.dataset.copy;
    this.button = root.querySelector('button');
    this.label = this.button.textContent;
    this.button.addEventListener('click', () => this.copy());
  }

  /** Copies the command and confirms it on the button. */
  async copy() {
    try {
      // The Clipboard API needs a secure context, so it's missing over plain HTTP.
      await navigator.clipboard.writeText(this.text);
      this.confirm('Copied');
    } catch {
      this.confirm('Press Command-C');
      const range = document.createRange();
      range.selectNodeContents(this.button.previousElementSibling);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    }
  }

  /**
   * Shows a short confirmation in the button, then restores its label.
   *
   * - Parameter message: The text to show.
   */
  confirm(message) {
    this.button.textContent = message;
    this.button.dataset.done = '';
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.button.textContent = this.label;
      delete this.button.dataset.done;
    }, 1800);
  }
}

/** Tabs that follow the ARIA tabs pattern, with arrow key movement. */
class Tabs {
  /** - Parameter root: The element marked `data-tabs`. */
  constructor(root) {
    this.tabs = [...root.querySelectorAll('[role="tab"]')];
    this.tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => this.activate(i));
      tab.addEventListener('keydown', (e) => {
        const moves = { ArrowRight: 1, ArrowLeft: -1, Home: -i, End: this.tabs.length - 1 - i };
        if (!(e.key in moves)) return;
        e.preventDefault();
        const next = (i + moves[e.key] + this.tabs.length) % this.tabs.length;
        this.activate(next);
        this.tabs[next].focus();
      });
    });
  }

  /**
   * Shows one tab's panel and hides the rest.
   *
   * - Parameter index: The tab to show.
   */
  activate(index) {
    withTransition(() => {
      this.tabs.forEach((tab, i) => {
        const on = i === index;
        tab.setAttribute('aria-selected', String(on));
        tab.tabIndex = on ? 0 : -1;
        document.getElementById(tab.getAttribute('aria-controls')).hidden = !on;
      });
    });
  }
}

/**
 * A muted clip that loops while it's on screen, with a button to pause it.
 *
 * The clip plays only while at least a third of it is visible, so clips in
 * hidden tabs or further down the page cost nothing until they're seen.
 * It starts paused when the visitor prefers reduced motion or has asked to
 * save data, and stays on its poster when the browser refuses to autoplay,
 * as iOS does in Low Power Mode.
 */
class LoopClip {
  /** - Parameter root: The element marked `data-clip`, whose value names the clip for the button. */
  constructor(root) {
    this.root = root;
    this.video = root.querySelector('video');
    this.button = root.querySelector('.clip__toggle');
    this.label = this.button.querySelector('[data-clip-label]');
    this.name = root.dataset.clip;
    this.wanted = !prefersReducedMotion() && navigator.connection?.saveData !== true;
    this.visible = false;

    this.button.hidden = false;
    this.button.addEventListener('click', () => {
      this.wanted = !this.wanted;
      this.sync();
    });
    this.setUpFullScreen(root.querySelector('.clip__expand'));
    this.video.addEventListener('playing', () => { root.dataset.ready = ''; });
    new IntersectionObserver(([entry]) => {
      this.visible = entry.isIntersecting;
      this.sync();
    }, { threshold: 0.33 }).observe(root);
    this.render();
  }

  /**
   * Offers the clip full screen, where a phone can turn it sideways to read it.
   * iPhone has no element full screen, only the video's own.
   *
   * - Parameter expand: The full screen button.
   */
  setUpFullScreen(expand) {
    const video = this.video;
    const enter = video.requestFullscreen ? () => video.requestFullscreen()
      : video.webkitEnterFullscreen ? () => video.webkitEnterFullscreen() : null;
    if (!enter) return;
    expand.hidden = false;
    expand.setAttribute('aria-label', `Show ${this.name} full screen`);
    expand.addEventListener('click', () => {
      this.wanted = true;
      this.sync();
      // Full screen needs the video's metadata, which a clip that hasn't played yet doesn't have.
      if (video.readyState >= HTMLMediaElement.HAVE_METADATA) enter();
      else video.addEventListener('loadedmetadata', () => enter(), { once: true });
    });
  }

  /** Plays or pauses the video to match what the visitor wants and what's on screen. */
  sync() {
    if (this.wanted && this.visible) {
      this.video.play().catch((error) => {
        // AbortError only means a pause came first; NotAllowedError is a refusal.
        if (error.name !== 'NotAllowedError') return;
        this.wanted = false;
        this.render();
      });
    } else if (!this.video.paused) {
      this.video.pause();
    }
    this.render();
  }

  /** Updates the button and the clip's state to match. */
  render() {
    const verb = this.wanted ? 'Pause' : 'Play';
    this.label.textContent = verb;
    this.button.setAttribute('aria-label', `${verb} ${this.name}`);
    this.root.toggleAttribute('data-playing', this.wanted);
  }
}

/**
 * A modal dialog that shows a capture fitted to the screen, and at actual
 * size when the capture is selected. The captures are 2x, so actual size is
 * half their pixel width: the size of the window on a Retina Mac.
 */
class Lightbox {
  /** - Parameter dialog: The `dialog` element marked `data-lightbox`. */
  constructor(dialog) {
    // Safari before 15.4 has no dialog element; the captures then stay as they are.
    if (typeof dialog.showModal !== 'function') return;
    this.dialog = dialog;
    this.zoom = dialog.querySelector('[data-lightbox-zoom]');
    this.img = dialog.querySelector('[data-lightbox-img]');
    document.querySelectorAll('[data-zoom]').forEach((button) => {
      button.addEventListener('click', () => this.open(button));
    });
    // Close on a backdrop click where `closedby` isn't supported yet.
    dialog.addEventListener('click', (e) => { if (e.target === dialog && !this.isActual) dialog.close(); });
    dialog.addEventListener('close', () => this.setActual(false));
    this.zoom.addEventListener('click', (e) => this.toggle(e));
  }

  /** Whether the capture is shown at actual size. */
  get isActual() { return this.dialog.classList.contains('is-actual'); }

  /**
   * Opens the dialog with the button's capture.
   *
   * - Parameter button: The button that was pressed.
   */
  open(button) {
    const source = button.querySelector('img');
    const width = Number(source.getAttribute('width'));
    // Browsers without AVIF render the PNG fallback; show them that.
    this.img.src = /\.png$/.test(source.currentSrc) ? source.currentSrc : button.dataset.zoom;
    this.img.alt = source.alt;
    this.img.width = width;
    this.img.height = Number(source.getAttribute('height'));
    this.img.style.setProperty('--actual-width', `${width / 2}px`);
    this.dialog.setAttribute('aria-label', source.alt);
    this.dialog.showModal();
  }

  /**
   * Switches between fitted and actual size, keeping the selected point in view.
   *
   * - Parameter event: The click; a keyboard press has no point, so it centers.
   */
  toggle(event) {
    const box = this.img.getBoundingClientRect();
    const pointer = event.detail > 0;
    const fx = pointer ? (event.clientX - box.left) / box.width : 0.5;
    const fy = pointer ? (event.clientY - box.top) / box.height : 0.5;
    this.setActual(!this.isActual);
    if (!this.isActual) return;
    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = this.zoom;
    this.dialog.scrollTo(
      offsetLeft + fx * offsetWidth - this.dialog.clientWidth / 2,
      offsetTop + fy * offsetHeight - this.dialog.clientHeight / 2,
    );
  }

  /**
   * - Parameter on: Whether to show the capture at actual size.
   */
  setActual(on) {
    this.dialog.classList.toggle('is-actual', on);
    this.zoom.setAttribute('aria-pressed', String(on));
  }
}

/** Marks the navigation link for the section on screen. */
class SectionSpy {
  constructor() {
    const links = new Map([...document.querySelectorAll('.nav-list a[href^="#"]')].map((a) => [a.getAttribute('href').slice(1), a]));
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        const link = links.get(entry.target.id);
        if (!link) return;
        if (entry.isIntersecting) {
          links.forEach((a) => a.removeAttribute('aria-current'));
          link.setAttribute('aria-current', 'true');
        } else if (link.getAttribute('aria-current')) {
          link.removeAttribute('aria-current');
        }
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    links.forEach((_, id) => { const s = document.getElementById(id); if (s) io.observe(s); });
  }
}

document.querySelectorAll('[data-copy]').forEach((root) => new CopyField(root));
document.querySelectorAll('[data-tabs]').forEach((root) => new Tabs(root));
document.querySelectorAll('[data-clip]').forEach((root) => new LoopClip(root));
document.querySelectorAll('[data-lightbox]').forEach((root) => new Lightbox(root));
new SectionSpy();
