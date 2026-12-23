import { Component, type ReactNode } from "react";

/** Se una pagina va in errore resta il resto dell'app, con un modo per ripartire (mai la schermata bianca). */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="mx-auto mt-10 max-w-sm" role="alert">
        <h1 className="h1">Qualcosa è andato storto</h1>
        <p className="mt-2 text-[15px] muted">I turni salvati sono al sicuro. Ricarica la pagina; se succede di nuovo, scrivi all'amministratore cosa stavi facendo.</p>
        <button className="btn btn-primary mt-5" onClick={() => location.reload()}>Ricarica</button>
      </div>
    );
  }
}
