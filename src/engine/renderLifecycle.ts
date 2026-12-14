export interface RenderResultIdentity {
  mounted: boolean;
  requestVersion: number;
  currentVersion: number;
  requestProjectId: string;
  currentProjectId: string;
}

/** A render response may update the viewer only while its document/version is current. */
export function isCurrentRenderResult(identity: RenderResultIdentity): boolean {
  return identity.mounted &&
    identity.requestVersion === identity.currentVersion &&
    identity.requestProjectId === identity.currentProjectId;
}
