import type { Request, RequestHandler } from 'express';

export type SitAction = 'location.create' | 'location.read' | 'location.update' | 'location.status' | 'transfer.request' | 'transfer.read' | 'transfer.decide' | 'transfer.dispatch' | 'transfer.receive';
export interface AuthorizedPrincipal { subjectId: string }
export interface AuthorizationPort { authorize(request: Request, action: SitAction): Promise<AuthorizedPrincipal | null> }

declare global { namespace Express { interface Request { principal?: AuthorizedPrincipal } } }

export function requireAuthorization(port: AuthorizationPort, action: SitAction): RequestHandler {
  return async (request, response, next) => {
    try {
      const principal = await port.authorize(request, action);
      if (principal) { request.principal = principal; return next(); }
      response.status(request.header('authorization') ? 403 : 401).json({ error: { code: request.header('authorization') ? 'FORBIDDEN' : 'UNAUTHENTICATED', message: 'Authorization denied' } });
    } catch (error) { next(error); }
  };
}

export class UnconfiguredIamAdapter implements AuthorizationPort {
  async authorize(): Promise<AuthorizedPrincipal | null> { throw new Error('IAM adapter is not configured'); }
}

export class DevelopmentIamAdapter implements AuthorizationPort {
  private readonly actors: Record<string, AuthorizedPrincipal & { actions: SitAction[] }> = {
    'demo-site-admin': { subjectId: 'local-site-admin', actions: ['location.create', 'location.read', 'location.update', 'location.status'] },
    'demo-requester': { subjectId: 'local-requester', actions: ['transfer.request', 'transfer.read'] },
    'demo-manager': { subjectId: 'local-manager', actions: ['transfer.decide', 'transfer.read'] },
    'demo-storekeeper': { subjectId: 'local-storekeeper', actions: ['transfer.dispatch', 'transfer.receive', 'transfer.read'] },
  };
  async authorize(request: Request, action: SitAction): Promise<AuthorizedPrincipal | null> {
    const token = request.header('authorization')?.replace(/^Bearer\s+/i, '');
    const actor = token ? this.actors[token] : undefined;
    return actor?.actions.includes(action) ? { subjectId: actor.subjectId } : null;
  }
}
