import { useEffect, useId, useLayoutEffect, useRef, useState, type ChangeEvent, type CSSProperties, type ReactNode, type RefObject, type TextareaHTMLAttributes } from 'react';
import { COMMENT_CHARACTER_LIMIT, commentCharacters, commentOverflowIndex, countCommentCharacters } from '@uzbite/shared';
import { useCopy } from './AccountPrimitives';

// DesignBookmark spring-follow, spring-pop and spring-settle, with unit mass.
const follow = { stiffness: 900, damping: 50 };
const pop = { stiffness: 520, damping: 16 };
const settle = { stiffness: 280, damping: 22 };
type Spring = { value: number; velocity: number };

function stepSpring(spring: Spring, target: number, { stiffness, damping }: typeof follow, dt: number) {
  const steps = Math.max(1, Math.ceil(dt * 120));
  const step = dt / steps;
  for (let index = 0; index < steps; index++) {
    spring.velocity += (stiffness * (target - spring.value) - damping * spring.velocity) * step;
    spring.value += spring.velocity * step;
  }
  if (Math.abs(target - spring.value) > .001 || Math.abs(spring.velocity) > .01) return true;
  spring.value = target;
  spring.velocity = 0;
  return false;
}

type TextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'defaultValue' | 'maxLength' | 'onChange'> & {
  value: string;
  onValueChange: (value: string) => void;
  label?: string;
  actions?: ReactNode;
  autoGrow?: boolean;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
};
type Overflow = { id: number; x: number; y: number; spacing: number; characters: string[] };

export function CharacterLimitTextarea({ value, onValueChange, label, actions, autoGrow = false, inputRef, id, rows = 3, ...props }: TextareaProps) {
  const c = useCopy();
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const hintId = `${fieldId}-limit`;
  const length = countCommentCharacters(value);
  const remaining = COMMENT_CHARACTER_LIMIT - length;
  const progress = Math.min(1, length / COMMENT_CHARACTER_LIMIT);
  const [overflow, setOverflow] = useState<Overflow>();
  const [rejected, setRejected] = useState(0);
  const rejectedInput = useRef<{ field: HTMLTextAreaElement; caret: number; text: string } | null>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const fallLayer = useRef<HTMLDivElement>(null);
  const fill = useRef<SVGCircleElement>(null);
  const meter = useRef<HTMLSpanElement>(null);
  const count = useRef<HTMLSpanElement>(null);
  const motion = useRef({ previousLength: length, previousRejection: 0, fill: { value: progress, velocity: 0 }, count: { value: 1, velocity: 0 }, shake: { value: 0, velocity: 0 } });

  useEffect(() => {
    const current = motion.current;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (length !== current.previousLength) current.count.value = 1.17;
    if (rejected !== current.previousRejection) current.shake.velocity = -125;
    current.previousLength = length;
    current.previousRejection = rejected;
    if (reduce) {
      current.fill = { value: progress, velocity: 0 };
      current.count = { value: 1, velocity: 0 };
      current.shake = { value: 0, velocity: 0 };
    }
    let frame = 0;
    let last = performance.now();
    function draw(now: number) {
      const dt = Math.min((now - last) / 1000, .034);
      last = now;
      const filling = stepSpring(current.fill, progress, follow, dt);
      const popping = stepSpring(current.count, 1, pop, dt);
      const shaking = stepSpring(current.shake, 0, settle, dt);
      if (fill.current) fill.current.style.strokeDashoffset = String(1 - Math.max(0, Math.min(1, current.fill.value)));
      if (count.current) count.current.style.transform = `scale(${current.count.value})`;
      if (meter.current) meter.current.style.transform = `translateX(${current.shake.value}px)`;
      if (!reduce && (filling || popping || shaking)) frame = requestAnimationFrame(draw);
    }
    draw(last);
    return () => cancelAnimationFrame(frame);
  }, [progress, rejected, length]);

  useLayoutEffect(() => {
    if (!rejectedInput.current || !mirror.current || !fallLayer.current) return;
    const { field, caret, text } = rejectedInput.current;
    rejectedInput.current = null;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const marker = document.createElement('span');
    marker.textContent = '\u200b';
    mirror.current.style.width = `${field.clientWidth}px`;
    mirror.current.replaceChildren(value.slice(0, caret), marker, value.slice(caret));
    const fieldBounds = field.getBoundingClientRect();
    const caretBounds = marker.getBoundingClientRect();
    const layerBounds = fallLayer.current.getBoundingClientRect();
    const nextX = caretBounds.left - layerBounds.left + 16;
    const caretY = caretBounds.top - layerBounds.top - field.scrollTop;
    const rightEdge = layerBounds.width - 24;
    const besideCaret = caret === value.length && nextX <= rightEdge;
    const x = besideCaret ? nextX : rightEdge;
    const bottom = fieldBounds.bottom - layerBounds.top;
    const y = besideCaret ? Math.min(bottom, Math.max(fieldBounds.top - layerBounds.top, caretY) + 5) : bottom;
    const spacing = besideCaret ? Math.min(7, (rightEdge - nextX) / 7) : -6;
    const characters: string[] = [];
    for (const character of commentCharacters(text)) {
      characters.push(character.trim() ? character : '·');
      if (characters.length === 8) break;
    }
    setOverflow({ id: rejected, x, y, spacing, characters: characters.length ? characters : ['…'] });
  }, [rejected, value]);

  function change(event: ChangeEvent<HTMLTextAreaElement>) {
    const field = event.currentTarget;
    const proposed = field.value;
    const end = commentOverflowIndex(proposed);
    if (end === undefined || (remaining < 0 && countCommentCharacters(proposed) <= length)) {
      onValueChange(proposed);
      return;
    }
    // Trim overflow at the end of the field without discarding a suffix or shortening a saved draft.
    const canTrim = remaining >= 0 && field.selectionEnd === proposed.length;
    const accepted = canTrim ? proposed.slice(0, end) : value;
    const caret = canTrim ? end : Math.min(field.selectionStart, value.length);
    field.value = accepted;
    field.setSelectionRange(caret, caret);
    rejectedInput.current = { field, caret, text: canTrim ? proposed.slice(end) : (event.nativeEvent as InputEvent).data ?? '' };
    setRejected(previous => previous + 1);
    onValueChange(accepted);
  }

  const state = remaining <= 0 ? 'full' : remaining <= 10 ? 'near' : 'normal';
  const counter = remaining < 0
    ? c(`Лимит ${COMMENT_CHARACTER_LIMIT} символов`, `Chegara — ${COMMENT_CHARACTER_LIMIT} ta belgi`, `Limit — ${COMMENT_CHARACTER_LIMIT} characters`)
    : c(`Осталось ${remaining} из ${COMMENT_CHARACTER_LIMIT} символов`, `${COMMENT_CHARACTER_LIMIT} ta belgidan ${remaining} tasi qoldi`, `${remaining} of ${COMMENT_CHARACTER_LIMIT} characters left`);

  return <div className="character-limit" data-limit={state}>
    {label && <label htmlFor={fieldId} className="character-limit-label">{label}</label>}
    <div className={autoGrow ? 'character-limit-area character-limit-area--grow' : 'character-limit-area'}>
      <textarea {...props} id={fieldId} rows={rows} ref={element => { if (inputRef) inputRef.current = element; }}
        className="character-limit-input" value={value} onChange={change} aria-invalid={remaining < 0 || undefined}
        aria-describedby={[props['aria-describedby'], hintId].filter(Boolean).join(' ')}/>
      {autoGrow && <div className="character-limit-sizer" aria-hidden="true" style={{ minHeight: `calc(${rows}lh + 2 * var(--limit-block-padding))` }}>
        {!value || value.endsWith('\n') ? value + '\u200b' : value}
      </div>}
      <div className="character-limit-mirror" ref={mirror} aria-hidden="true"/>
    </div>
    <div className="character-limit-footer">
      <span className="character-limit-meter" ref={meter}>
        <svg viewBox="0 0 24 24" width="23" height="23" aria-hidden="true">
          <circle className="character-limit-track" cx="12" cy="12" r="9"/>
          <circle className="character-limit-fill" ref={fill} cx="12" cy="12" r="9" pathLength="1"/>
        </svg>
        <span className="character-limit-count" ref={count} aria-hidden="true">{Math.max(remaining, 0)} / {COMMENT_CHARACTER_LIMIT}</span>
      </span>
      <span id={hintId} className="sr-only" aria-live={state === 'normal' ? 'off' : 'polite'}>{counter}</span>
      {actions && <div className="character-limit-actions">{actions}</div>}
    </div>
    <div className="character-limit-fall" ref={fallLayer} aria-hidden="true" onAnimationEnd={event => {
      if (event.target === event.currentTarget.lastElementChild) setOverflow(undefined);
    }}>
      {overflow?.characters.map((character, index) => <span key={`${overflow.id}-${index}`} style={{
        left: overflow.x + index * overflow.spacing, top: overflow.y + (index % 3) * 3,
        '--drift': `${Math.sign(overflow.spacing) * (4 + index * 3)}px`, '--turn': `${index % 2 ? -30 : 27}deg`, animationDelay: `${index * 40}ms`,
      } as CSSProperties}>{character}</span>)}
    </div>
  </div>;
}
