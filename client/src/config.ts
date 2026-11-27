/** Configuration injected by the server into the app page. */
export interface StuffConfig {
  csrfToken: string;
  username: string;
  /** Path prefix of the app (e.g. "/people/unruh/stuff"), "" if served at the root */
  urlPathPrefix: string;
  trashId: string;
}

declare global {
  interface Window {
    STUFF_CONFIG?: StuffConfig;
  }
}

export const config: StuffConfig = window.STUFF_CONFIG ?? {
  csrfToken: "",
  username: "",
  urlPathPrefix: "",
  trashId: "1",
};
