import { useEffect, useRef, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Retains the existing CSS loop while scrubbing its position during a drag. */
export function DraggableMarquee({ children, className, label }: { children: ReactNode; className: string; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    const track = element?.firstElementChild;
    if (!element || !(track instanceof HTMLElement)) return;
    let pointer: number | null = null;
    let start = 0;
    let previous = 0;
    let dragged = false;
    let animation: Animation | undefined;
    const resume = () => {
      if (!element.matches(":hover") && !element.contains(document.activeElement)) animation?.play();
    };
    const down = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0) return;
      pointer = event.pointerId;
      start = previous = event.clientX;
      dragged = false;
      animation = track.getAnimations()[0];
      animation?.pause();
    };
    const move = (event: PointerEvent) => {
      if (pointer !== event.pointerId) return;
      if (!dragged && Math.abs(event.clientX - start) < 6) return;
      dragged = true;
      element.setPointerCapture(event.pointerId);
      element.dataset.dragging = "true";
      const delta = event.clientX - previous;
      previous = event.clientX;
      const duration = Number(animation?.effect?.getTiming().duration);
      if (animation && duration > 0) {
        const distance = (track.scrollWidth + parseFloat(getComputedStyle(track).columnGap || "0")) / 2;
        const next = Number(animation.currentTime ?? 0) - delta * duration / distance;
        animation.currentTime = ((next % duration) + duration) % duration;
      } else element.scrollLeft -= delta;
      event.preventDefault();
    };
    const up = () => {
      if (pointer !== null && element.hasPointerCapture(pointer)) element.releasePointerCapture(pointer);
      pointer = null;
      delete element.dataset.dragging;
      resume();
    };
    const click = (event: MouseEvent) => {
      if (!dragged) return;
      event.preventDefault();
      event.stopPropagation();
      dragged = false;
    };
    const preventNativeDrag = (event: DragEvent) => event.preventDefault();
    const leave = () => { if (pointer === null) animation?.play(); };
    element.addEventListener("pointerdown", down);
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", up);
    element.addEventListener("pointercancel", up);
    element.addEventListener("click", click, true);
    element.addEventListener("dragstart", preventNativeDrag);
    element.addEventListener("pointerleave", leave);
    return () => {
      element.removeEventListener("pointerdown", down);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", up);
      element.removeEventListener("pointercancel", up);
      element.removeEventListener("click", click, true);
      element.removeEventListener("dragstart", preventNativeDrag);
      element.removeEventListener("pointerleave", leave);
    };
  }, []);
  /** Moves the loop by roughly one card so the carousel has visible controls. */
  const step = (direction: 1 | -1) => {
    const element = ref.current;
    const track = element?.firstElementChild;
    if (!element || !(track instanceof HTMLElement)) return;
    const card = track.firstElementChild instanceof HTMLElement ? track.firstElementChild.offsetWidth : 300;
    const gap = parseFloat(getComputedStyle(track).columnGap || "0");
    const animation = track.getAnimations()[0];
    const duration = Number(animation?.effect?.getTiming().duration);
    if (animation && duration > 0) {
      // The keyframe travels half the rendered track width, not scrollWidth.
      // Focus keeps autoplay paused so a click has one predictable result.
      animation.pause();
      const distance = track.getBoundingClientRect().width / 2;
      if (distance <= 0) return;
      const next = Number(animation.currentTime ?? 0) + direction * (card + gap) * duration / distance;
      animation.currentTime = ((next % duration) + duration) % duration;
    } else element.scrollBy({ left: direction * (card + gap), behavior: "smooth" });
  };
  const control = "size-11 rounded-full border border-border bg-background text-foreground shadow-none hover:border-gold-ink hover:bg-gold hover:text-gold-foreground";
  return (
    <div onBlur={(event) => {
      if (event.currentTarget.contains(event.relatedTarget)) return;
      const track = ref.current?.firstElementChild;
      if (track instanceof HTMLElement && !ref.current?.matches(":hover")) track.getAnimations()[0]?.play();
    }}>
      <div ref={ref} role="region" aria-label={label} className={`draggable-marquee ${className}`}>{children}</div>
      <div className="container-x mt-4 flex justify-end gap-2">
        <Button type="button" variant="outline" size="icon" className={control} aria-label={`Previous — ${label}`} onClick={() => step(-1)}><ChevronLeft /></Button>
        <Button type="button" variant="outline" size="icon" className={control} aria-label={`Next — ${label}`} onClick={() => step(1)}><ChevronRight /></Button>
      </div>
    </div>
  );
}