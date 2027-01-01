/**
 * The learner's answers per skill of a course: what the tutor's checks, the
 * quizzes and the final check showed. One record in the learner's `skillMap`
 * session of the runtime store, replaced by the next, like the learning
 * position (`lib/server/courses/progress.ts`). The levels are worked out from
 * it when read (`lib/tutor/skill-map.ts`), so a change of the rules needs no
 * migration.
 */
import { randomUUID } from 'node:crypto';

import type { Queryable } from '@openmaic/storage/document/pg';

import { fenceOwnerWrite } from '@/lib/persistence/owner-merges';
import { runTransaction, type TransactionSource } from '@/lib/persistence/owner-transaction';
import { getServerPersistenceProvider } from '@/lib/persistence/server-provider';
import { authorizeCourseRead } from '@/lib/server/courses/access';
import { lockLearnerState, putLearnerRecord } from '@/lib/server/courses/learner-record';
import type { OwnerPrincipal } from '@/lib/server/identity/types';
import {
  courseSkills,
  MAX_EVIDENCE_PER_SKILL,
  skillKey,
  skillStates,
  type SkillEvidence,
  type SkillState,
} from '@/lib/tutor/skill-map';

const KIND = 'skillMap';

interface StoredSkillMap {
  payloadVersion: 1;
  /** By skill key. */
  evidence: Record<string, SkillEvidence[]>;
}

export interface NewEvidence {
  /** The skill's name, as the course names it. */
  skill: string;
  sceneId?: string;
  evidence: SkillEvidence;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function storedOf(payload: unknown): StoredSkillMap {
  const evidence: Record<string, SkillEvidence[]> = {};
  const raw = isRecord(payload) && isRecord(payload.evidence) ? payload.evidence : {};
  for (const [key, list] of Object.entries(raw)) {
    if (Array.isArray(list)) evidence[key] = list.filter(isRecord) as unknown as SkillEvidence[];
  }
  return { payloadVersion: 1, evidence };
}

/** The newest record: a claim can leave a learner two sessions of one course. */
async function latest(
  db: Queryable,
  ownerId: string,
  courseId: string,
): Promise<{ sessionId: string; seq: number; stored: StoredSkillMap } | null> {
  const { rows } = await db.query<{ session_id: string; seq: string; data: { payload?: unknown } }>(
    `SELECT records.session_id, records.seq::text, records.data
       FROM runtime_sessions AS sessions
       JOIN runtime_records AS records ON records.session_id = sessions.id
      WHERE sessions.stage_id = $1 AND sessions.learner_key = $2 AND sessions.kind = $3
      ORDER BY records.created_at DESC, records.seq DESC
      LIMIT 1`,
    [courseId, ownerId, KIND],
  );
  const row = rows[0];
  return row
    ? { sessionId: row.session_id, seq: Number(row.seq), stored: storedOf(row.data?.payload) }
    : null;
}

/** The outline of a course as stored with it, or none. */
async function courseOutlines(db: Queryable, courseId: string): Promise<unknown[]> {
  const { rows } = await db.query<{ outlines: unknown }>(
    `SELECT data -> 'outlines' AS outlines FROM document_outlines WHERE stage_id = $1`,
    [courseId],
  );
  const outlines = rows[0]?.outlines;
  return Array.isArray(outlines) ? outlines : [];
}

type OutlineRow = Parameters<typeof courseSkills>[0][number];

const outlineRows = (outlines: readonly unknown[]): OutlineRow[] =>
  outlines.filter(
    (outline): outline is OutlineRow => isRecord(outline) && typeof outline.id === 'string',
  );

/** The course's skills with the learner's levels, for whoever may read the course. */
export async function readSkillStates(
  db: Queryable,
  principal: OwnerPrincipal,
  courseId: string,
): Promise<SkillState[]> {
  await authorizeCourseRead(db, principal, courseId);
  const skills = courseSkills(outlineRows(await courseOutlines(db, courseId)));
  if (skills.length === 0) return [];
  const found = await latest(db, principal.ownerId, courseId);
  return skillStates(skills, found?.stored.evidence ?? {});
}

/** The skill states from an outline the caller already has, with the stored evidence. */
export async function readSkillStatesFor(
  db: Queryable,
  ownerId: string,
  courseId: string,
  outlines: readonly unknown[],
): Promise<SkillState[]> {
  const skills = courseSkills(outlineRows(outlines));
  if (skills.length === 0) return [];
  const found = await latest(db, ownerId, courseId);
  return skillStates(skills, found?.stored.evidence ?? {});
}

/**
 * Add answers in the caller's transaction. An answer for a skill the course
 * doesn't name is kept by its key anyway: the outline may name it later.
 */
export async function addSkillEvidenceIn(
  db: Queryable,
  ownerId: string,
  courseId: string,
  items: readonly NewEvidence[],
): Promise<void> {
  const usable = items.filter((item) => item.skill.trim().length > 0);
  if (usable.length === 0) return;
  await lockLearnerState(db, KIND, ownerId, courseId);
  const found = await latest(db, ownerId, courseId);
  const evidence = { ...(found?.stored.evidence ?? {}) };
  let added = 0;
  for (const item of usable) {
    const key = skillKey(item.skill);
    const list = evidence[key] ?? [];
    const { ref } = item.evidence;
    if (ref && list.some((known) => known.ref === ref)) continue;
    evidence[key] = [...list, item.evidence].slice(-MAX_EVIDENCE_PER_SKILL);
    added += 1;
  }
  if (added === 0) return;
  const payload: StoredSkillMap = { payloadVersion: 1, evidence };
  await putLearnerRecord(db, {
    sessionId: found?.sessionId ?? `${KIND}-${randomUUID()}`,
    replaces: found ? found.seq : null,
    kind: KIND,
    courseId,
    ownerId,
    sceneId: usable.at(-1)?.sceneId ?? courseId,
    payload: payload as unknown as Parameters<typeof putLearnerRecord>[1]['payload'],
    status: 'active',
    at: new Date().toISOString(),
  });
}

/** Add answers in a transaction of their own, for a learner who may read the course. */
export async function addSkillEvidence(
  principal: OwnerPrincipal,
  courseId: string,
  items: readonly NewEvidence[],
): Promise<void> {
  const { ownerId } = principal;
  const { pool } = await getServerPersistenceProvider(process.env.DATABASE_URL ?? '');
  await runTransaction(pool as unknown as TransactionSource, async (db) => {
    await fenceOwnerWrite(db, ownerId, courseId);
    await authorizeCourseRead(db, principal, courseId);
    await addSkillEvidenceIn(db, ownerId, courseId, items);
  });
}
