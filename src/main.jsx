import React, { Component } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import './wisal-figma-theme.css';
import './wisal-explore-profile.css';

const rootElement = document.getElementById('root');

function BootFailure({ title, error, diagnostics }) {
  const detail = error instanceof Error ? error.message : String(error || 'Unknown startup error');
  const stack = error instanceof Error ? error.stack : '';
  const componentStack = diagnostics?.componentStack || '';
  return (
    <main role="alert" style={{ minHeight: '100vh', display: 'grid', placeContent: 'center', gap: 12, padding: 24, background: '#193653', color: '#F7FAFF', fontFamily: 'system-ui, sans-serif', textAlign: 'center' }}>
      <h1 style={{ margin: 0 }}>WISAAL</h1>
      <h2 style={{ margin: 0, fontSize: 20 }}>{title}</h2>
      <p style={{ maxWidth: 520, margin: 0, color: '#B6C9DD', overflowWrap: 'anywhere' }}>{detail}</p>
      {(stack || componentStack) && <details style={{ width: 'min(760px, 90vw)', textAlign: 'left', color: '#B6C9DD' }}><summary style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center' }}>Technical error details</summary><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: '42vh', overflow: 'auto', padding: 12, borderRadius: 7, background: '#10283F', color: '#F7FAFF', fontSize: 12 }}>{[stack, componentStack].filter(Boolean).join('\\n\\nReact component stack:\\n')}</pre></details>}
      <button type="button" onClick={() => window.location.reload()} style={{ justifySelf: 'center', minHeight: 48, padding: '0 20px', border: 0, borderRadius: 7, background: '#3979B8', color: '#fff', fontWeight: 600 }}>Reload WISAAL</button>
    </main>
  );
}

class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    console.error('WISAAL render failed:', error, info?.componentStack || '');
    this.setState({ diagnostics: { componentStack: info?.componentStack || '' } });
  }
  render() {
    if (this.state.error) return <BootFailure title="WISAAL could not start" error={this.state.error} diagnostics={this.state.diagnostics} />;
    return this.props.children;
  }
}

if (!rootElement) {
  document.body.innerHTML = '<main style="padding:24px;font-family:system-ui">WISAAL startup failed: the application root element is missing.</main>';
} else {
  const root = createRoot(rootElement);
  root.render(<BootFailure title="Starting WISAAL…" error="Loading the application. Please wait." />);
  import('./App.jsx')
    .then(({ default: App }) => {
      root.render(<AppErrorBoundary><App /></AppErrorBoundary>);
    })
    .catch((error) => {
      console.error('WISAAL module loading failed:', error);
      root.render(<BootFailure title="WISAAL could not load" error={error} />);
    });
}
