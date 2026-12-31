import { useEffect, useState } from "react";

export function SweepConfirm(props: {
  title: string;
  expectedName: string;
  lines: string[];
  dire?: boolean;
  countdownSec?: number;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: (typed: string) => void;
}) {
  const [typed, setTyped] = useState("");
  const [left, setLeft] = useState(props.countdownSec ?? 0);
  const [armed, setArmed] = useState(false);
  const nameOk = typed.trim() === props.expectedName;

  useEffect(() => {
    if (!props.countdownSec || !nameOk) return;
    setLeft(props.countdownSec);
    const id = window.setInterval(() => {
      setLeft((value) => {
        if (value <= 1) {
          window.clearInterval(id);
          return 0;
        }
        return value - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [nameOk, props.countdownSec]);

  const ready = nameOk && left === 0;

  return (
    <div className={props.dire ? "sweep-screen" : "card stack"} role="dialog" aria-modal="true">
      <h2>{props.title}</h2>
      {props.lines.map((line) => <p key={line}>{line}</p>)}
      <label>Type {props.expectedName} to confirm
        <input value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Type the name to confirm" />
      </label>
      {props.countdownSec ? <p>{nameOk ? (left > 0 ? `Wait ${left} seconds.` : "The wait is over.") : "The countdown starts after the name matches."}</p> : null}
      <div className="row">
        {!armed ? (
          <button className="btn primary" disabled={!ready} onClick={() => setArmed(true)}>{props.confirmLabel}</button>
        ) : (
          <button className="btn primary" onClick={() => props.onConfirm(typed)}>Yes, do this</button>
        )}
        <button className="btn" onClick={props.onCancel}>Go back</button>
      </div>
    </div>
  );
}
