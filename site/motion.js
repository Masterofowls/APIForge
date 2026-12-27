// Motion shows what has just changed. Without GSAP or with reduced motion the page stays still.

const { gsap, ScrollTrigger } = window;
const still = () => !gsap || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A line under the address while GitHub answers, like a request on its way. */
export function fillProgress() {
  if (still()) return { finish() {} };
  const line = document.querySelector('.progress');
  const waiting = gsap.fromTo(
    line,
    { scaleX: 0, opacity: 1 },
    { scaleX: 0.85, duration: 2.5, ease: 'power3.out' },
  );
  return {
    finish() {
      waiting.kill();
      gsap
        .timeline()
        .to(line, { scaleX: 1, duration: 0.2, ease: 'power1.in' })
        .to(line, { opacity: 0, duration: 0.3 });
    },
  };
}

/** The files arrive one after another. */
export function revealRows() {
  if (still()) return;
  gsap.from('#files li', {
    opacity: 0,
    y: 12,
    duration: 0.35,
    stagger: 0.07,
    ease: 'power2.out',
    clearProps: 'all',
  });
}

/** The screenshot comes forward while it is scrolled into view. */
export function riseScreen() {
  if (still() || !ScrollTrigger) return;
  gsap.registerPlugin(ScrollTrigger);
  gsap.from('.screen', {
    scale: 0.92,
    y: 48,
    transformOrigin: '50% 0',
    ease: 'none',
    scrollTrigger: { trigger: '.tour', start: 'top 95%', end: 'top 35%', scrub: true },
  });
}

/** Fades out, lets `change` replace the picture and fades the new one in. */
export function swapScreen(change) {
  if (still()) {
    change();
    return;
  }
  const image = document.getElementById('shot');
  gsap.to(image, {
    opacity: 0,
    duration: 0.15,
    overwrite: true,
    onComplete() {
      change();
      image
        .decode()
        .catch(() => {})
        .finally(() => gsap.to(image, { opacity: 1, duration: 0.25 }));
    },
  });
}
