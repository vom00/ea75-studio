// A level or count that rolls digit by digit when it changes (180 ms), in tabular figures so it never changes width.
// Anything that is not a digit (a unit, a sign, a decimal point) stays put. Screen readers get the plain text once;
// with reduced motion the digits change in place (styles.css).

const DIGITS = Array.from({ length: 10 }, (_, i) => <span key={i}>{i}</span>);

export function Roll({ value }: { value: string | number }) {
  const chars = [...String(value)];
  return (
    <span className="roll">
      <span className="sr-only">{String(value)}</span>
      <span className="roll-row" aria-hidden>
        {chars.map((c, i) => {
          const key = chars.length - i; // counted from the right, so the ones column stays the same element
          const d = c.charCodeAt(0) - 48;
          if (d < 0 || d > 9) return <span key={key} className="roll-char">{c}</span>;
          return (
            <span key={key} className="roll-digit">
              <span className="roll-strip" style={{ transform: `translateY(${-d * 10}%)` }}>{DIGITS}</span>
            </span>
          );
        })}
      </span>
    </span>
  );
}
