import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, resetKey: props.resetKey };
  }

  static getDerivedStateFromProps(props, state) {
    if (state.resetKey !== props.resetKey) {
      return { hasError: false, error: null, resetKey: props.resetKey };
    }
    return null;
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }
      return null;
    }
    return this.props.children;
  }
}



export function PageLoadError() {
  return (
    <div className="min-h-[60vh] flex flex-col gap-3 items-center justify-center" role="alert">
      <p>This page could not load.</p>
      <button type="button" className="btn-primary" onClick={() => window.location.reload()}>Reload page</button>
    </div>
  );
}
