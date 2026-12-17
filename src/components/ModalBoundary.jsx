import { Component, Suspense } from "react";

// Shown while a lazy modal chunk loads, and when loading it fails (for example a stale
// tab after an update). Without it the user sees a dark, empty overlay.
function ModalNotice({ children, onClose }) {
  return (
    <div className="modalBackdrop" role="presentation" onClick={onClose}>
      <section className="hiddenMenuModal settingsModal" role="status" onClick={(event) => event.stopPropagation()}>
        <div className="modalLoading">{children}</div>
      </section>
    </div>
  );
}

class LoadErrorBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) {
      return (
        <ModalNotice onClose={this.props.onClose}>
          Could not load this dialog. <button type="button" onClick={() => window.location.reload()}>Reload page</button>
        </ModalNotice>
      );
    }
    return this.props.children;
  }
}

export function LazyModal({ onClose, children }) {
  return (
    <LoadErrorBoundary onClose={onClose}>
      <Suspense fallback={<ModalNotice onClose={onClose}>Loading...</ModalNotice>}>{children}</Suspense>
    </LoadErrorBoundary>
  );
}
