export interface DatabaseHealthCheck {
  check(): Promise<void>;
}
