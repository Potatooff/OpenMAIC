/**
 * POST /api/course-brief  { requirement }
 *   -> { questions: [{ id, question, options }], slideTemplates: { names, default } | null }
 *
 * The few questions asked before a course is generated. Best effort: no
 * model, a slow or unreadable answer all give `questions: []`, and the home
 * page starts the course as asked.
 */
import type { NextRequest } from 'next/server';
import { SLIDE_TEMPLATE_NAMES } from '@openmaic/generation';
import { isSlideLayoutsEnabled, slideLayoutTheme } from '@/lib/config/slide-layouts';
import { apiError } from '@/lib/server/api-response';
import { generateBriefQuestions } from '@/lib/server/course-brief/questions';
import { resolveRequestOwner } from '@/lib/server/identity/resolve';
import {
  attachOwnerCookies,
  invalidOwnerCredentialResponse,
} from '@/lib/server/identity/with-owner';
import { requestWorkspaceId } from '@/lib/server/model-config/runtime';
import { answerForOwner } from '@/lib/server/service-calls/request';

export const runtime = 'nodejs';

const MAX_BODY_CHARS = 20_000;

export async function POST(req: NextRequest) {
  const owner = await resolveRequestOwner(req);
  if (!owner.ok) return invalidOwnerCredentialResponse();
  const answer = await answerForOwner(req, owner.principal.ownerId, async () => {
    const raw = await req.text();
    if (raw.length > MAX_BODY_CHARS) {
      return apiError('INVALID_REQUEST', 413, 'The request is too long');
    }
    let requirement: unknown;
    try {
      requirement = (JSON.parse(raw) as { requirement?: unknown }).requirement;
    } catch {
      return apiError('INVALID_REQUEST', 400, 'The body must be JSON');
    }
    if (typeof requirement !== 'string' || !requirement.trim()) {
      return apiError('MISSING_REQUIRED_FIELD', 400, 'Missing required field: requirement');
    }
    const questions = await generateBriefQuestions(requirement, await requestWorkspaceId(req));
    // The slide look is asked here too, but only where slides are made from
    // layouts: free-form slides have no template to pick.
    const slideTemplates = isSlideLayoutsEnabled()
      ? { names: [...SLIDE_TEMPLATE_NAMES], default: slideLayoutTheme() }
      : null;
    return Response.json({ questions, slideTemplates });
  });
  return attachOwnerCookies(answer, owner.setCookies);
}
