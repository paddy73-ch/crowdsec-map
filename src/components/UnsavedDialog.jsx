import { useEffect, useRef } from "react";

// Asked when the Settings dialog is about to drop changes: on a tab change or on closing.
export function UnsavedDialog({ canSave, onSave, onDiscard, onStay }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current.open) ref.current.showModal();
  }, []);
  return (
    <dialog ref={ref} className="unsavedDialog" aria-labelledby="unsaved-title" onCancel={(event) => { event.preventDefault(); onStay(); }}>
      <strong id="unsaved-title">Save your changes?</strong>
      <p>This tab has changes that are not saved yet.</p>
      <div className="notifyActions">
        <button type="button" disabled={!canSave} onClick={onSave}>Save</button>
        <button type="button" className="secondaryButton" onClick={onDiscard}>Discard</button>
        <button type="button" className="secondaryButton" onClick={onStay}>Keep editing</button>
      </div>
    </dialog>
  );
}
