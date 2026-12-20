import { useState, type KeyboardEvent } from "react";
import { parseBatch } from "../lib/studentId";

interface Props {
  value: string;
  error?: string;
  history: string[];
  onChange: (value: string) => void;
  onClearHistory: () => void;
}

/** Text field with suggestions from IDs used earlier in this browser. */
export function StudentIdField({ value, error, history, onChange, onClearHistory }: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const query = value.trim().toLowerCase();
  const matches = history.filter((id) => id.toLowerCase().includes(query) && id.toLowerCase() !== query);
  const expanded = open && matches.length > 0;
  const batch = parseBatch(value);

  function close() {
    setOpen(false);
    setActive(-1);
  }

  function choose(id: string) {
    onChange(id);
    close();
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") close();
    else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && matches.length > 0) {
      e.preventDefault();
      setOpen(true);
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i === -1 && step === -1 ? matches.length - 1 : (i + step + matches.length) % matches.length));
    } else if (e.key === "Enter" && expanded && matches[active]) {
      e.preventDefault();
      choose(matches[active]);
    }
  }

  return (
    <div className="field">
      <label htmlFor="studentId">Student ID</label>
      <div className="combo">
        <input
          id="studentId"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          maxLength={20}
          role="combobox"
          aria-expanded={expanded}
          aria-controls="studentId-list"
          aria-autocomplete="list"
          aria-activedescendant={expanded && active >= 0 ? `studentId-option-${active}` : undefined}
          aria-invalid={!!error}
          aria-describedby="studentId-note"
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={close}
          onKeyDown={onKeyDown}
        />
        <ul id="studentId-list" role="listbox" aria-label="Student IDs used before" hidden={!expanded}>
          {matches.map((id, i) => (
            <li
              key={id}
              id={`studentId-option-${i}`}
              role="option"
              aria-selected={i === active}
              // Keeps focus in the input, so its blur doesn't close the list first.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(id)}
            >
              {id}
            </li>
          ))}
        </ul>
      </div>
      <p id="studentId-note" className={error ? "error" : "hint"}>
        {error ?? (batch ? `Batch ${batch}` : "Your batch is read from the 4th to 6th digits.")}
      </p>
      {history.length > 0 && (
        <p className="hint">
          Used IDs are saved only in this browser on this device.{" "}
          <button type="button" className="link" onClick={onClearHistory}>
            Clear history
          </button>
        </p>
      )}
    </div>
  );
}
