import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import "@fontsource-variable/inter";
import "./style.css";
import App from "./App";
import { client } from "./services/api";
class Boundary extends React.Component {
  state = {};
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    return this.state.error ? (
      <main className="empty">
        <h2>Unable to display this page</h2>
        <p>{this.state.error.message}</p>
        <a className="btn" href="/">
          Return home
        </a>
      </main>
    ) : (
      this.props.children
    );
  }
}
createRoot(document.getElementById("root")).render(
  <Boundary>
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <App />
        <Toaster position="top-center" theme="dark" />
      </BrowserRouter>
    </QueryClientProvider>
  </Boundary>,
);
