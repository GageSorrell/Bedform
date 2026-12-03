"use client";

import { useId, useState, type FormEvent } from "react";

import { CodeLength, NormalizeCode } from "../_phone/Protocol";

/** Manual entry of a phone input pairing code from Minecraft. */
export function PairForm() {
  const fieldId: string = useId();
  const hintId: string = useId();
  const errorId: string = useId();
  const [ value, setValue ] = useState<string>("");
  const [ error, setError ] = useState<string | undefined>();

  const submit = (Event: FormEvent<HTMLFormElement>): void => {
    Event.preventDefault();
    const code: string | undefined = NormalizeCode(value);
    if (code === undefined) {
      setError(`Enter the ${CodeLength}-character code that Minecraft shows. It starts with a number.`);
      return;
    }

    window.location.assign(`/pair/${code}`);
  };

  return (
    <form className="landing-pair-form" onSubmit={submit} noValidate>
      <div className="ore-textfield">
        <label className="ore-textfield-label" htmlFor={fieldId}>Pairing code</label>
        <span className="ore-textfield-control">
          <input
            className="ore-textfield-input"
            id={fieldId}
            name="code"
            type="text"
            value={value}
            maxLength={16}
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            placeholder="1ABC234"
            aria-describedby={error === undefined ? hintId : `${hintId} ${errorId}`}
            aria-invalid={error === undefined ? undefined : true}
            onChange={(Event) => {
              setValue(Event.target.value);
              setError(undefined);
            }}
          />
        </span>
        <span className="ore-textfield-description" id={hintId}>
          Open the phone prompt in Minecraft to get a code, or scan its QR code instead.
        </span>
        {error === undefined ? null : <span className="ore-textfield-error" id={errorId} aria-live="polite">{error}</span>}
      </div>
      <button className="ore-button landing-pair-button" data-color="primary" type="submit">Pair phone</button>
    </form>
  );
}
