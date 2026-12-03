import { useCallback, useEffect, useRef, useState } from 'react';

function pointAt(target, table) {
  const cell = target?.closest?.('[data-range-day]');
  if (!cell || !table.contains(cell)) return null;
  return { row: Number(cell.dataset.rangeRow), day: Number(cell.dataset.rangeDay) };
}

function endpoint(start, point, previous = start) {
  return { row: start.row < 0 ? -1 : point.row < 0 ? previous.row : point.row, day: point.day };
}

export function useShopeeDocumentRange() {
  const tableRef = useRef(null);
  const pointer = useRef(null);
  const ignoreClick = useRef(false);
  const [range, setRange] = useState(null);
  const [selecting, setSelecting] = useState(false);
  const [awaitingEnd, setAwaitingEnd] = useState(false);

  useEffect(() => {
    let animation = 0;
    function updateDrag() {
      const drag = pointer.current;
      const table = tableRef.current;
      if (!drag || !table) return;
      const [x, y] = drag.position;
      const hit = pointAt(document.elementFromPoint(x, y), table);
      if (hit) {
        const end = endpoint(drag.start, hit, drag.end);
        if (end.row !== drag.end.row || end.day !== drag.end.day) {
          drag.end = end;
          drag.moved = true;
          setRange({ start: drag.start, end });
          setAwaitingEnd(false);
        }
      }
      if (!drag.moved) return;
      const rect = table.getBoundingClientRect();
      if (y < rect.top || y > rect.bottom || x < rect.left || x > rect.right) return;
      const step = x > rect.right - 36 ? 12 : x < rect.left + 36 ? -12 : 0;
      if (!step) return;
      const before = table.scrollLeft;
      table.scrollLeft += step;
      if (table.scrollLeft !== before) animation = requestAnimationFrame(updateDrag);
    }

    function move(event) {
      const drag = pointer.current;
      if (!drag || drag.id !== event.pointerId) return;
      drag.position = [event.clientX, event.clientY];
      cancelAnimationFrame(animation);
      animation = requestAnimationFrame(updateDrag);
    }

    function finish(event) {
      if (pointer.current?.id !== event.pointerId) return;
      cancelAnimationFrame(animation);
      if (event.type === 'pointerup') {
        pointer.current.position = [event.clientX, event.clientY];
        updateDrag();
        cancelAnimationFrame(animation);
      }
      ignoreClick.current = pointer.current.moved;
      pointer.current = null;
    }

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    return () => {
      cancelAnimationFrame(animation);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
    };
  }, []);

  function onPointerDown(event) {
    ignoreClick.current = false;
    if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.pointerType === 'touch') return;
    const start = pointAt(event.target, event.currentTarget);
    if (start) pointer.current = { id: event.pointerId, start, end: start, position: [event.clientX, event.clientY], moved: false };
  }

  function onClickCapture(event) {
    const clicked = pointAt(event.target, event.currentTarget);
    if (!clicked) return;
    if (ignoreClick.current && event.detail > 0) {
      ignoreClick.current = false;
      event.preventDefault();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || (!selecting && !event.shiftKey && clicked.row !== -1)) return;
    event.preventDefault();
    const extending = range && (event.shiftKey || awaitingEnd);
    const start = extending ? range.start : clicked;
    setRange({ start, end: extending ? endpoint(start, clicked) : clicked });
    setAwaitingEnd(!extending && selecting);
  }

  const clearRange = useCallback(() => {
    pointer.current = null;
    setRange(null);
    setAwaitingEnd(false);
  }, []);

  function toggleSelecting() {
    setSelecting(!selecting);
    setAwaitingEnd(!selecting && Boolean(range));
  }

  return { tableRef, range, selecting, awaitingEnd, clearRange, toggleSelecting, onPointerDown, onClickCapture };
}
