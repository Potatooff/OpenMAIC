/**
 * The caller's skill map of a course (`lib/server/tutor/skill-evidence.ts`).
 */
import type { Queryable } from '@openmaic/storage/document/pg';

import { json, refuse, type OperationHandler } from '@/runtime/server/handler';
import { CourseReadTooLargeError } from '@/lib/persistence/owner-bound-document-store';
import { getServerPersistenceProvider } from '@/lib/persistence/server-provider';
import { readSkillStates } from '@/lib/server/tutor/skill-evidence';
import { TARGET_LEVEL } from '@/lib/tutor/skill-map';

import { commonRefusal } from './owner-command';

export const getSkillMap: OperationHandler<'getSkillMap'> = async ({ caller, params }) => {
  const { pool } = await getServerPersistenceProvider(process.env.DATABASE_URL ?? '');
  try {
    const states = await readSkillStates(
      pool as unknown as Queryable,
      caller.principal,
      params.id!,
    );
    return json(200, {
      skills: states.map((state) => ({
        name: state.name,
        level: state.level,
        startLevel: state.startLevel,
        answers: state.evidence.length,
        ...(state.lastChecked ? { lastChecked: state.lastChecked } : {}),
        sceneIds: state.sceneIds,
      })),
      target: TARGET_LEVEL,
    });
  } catch (error) {
    if (error instanceof CourseReadTooLargeError) {
      return refuse(413, 'COURSE_TOO_LARGE', 'The course is too large to read at once');
    }
    const refusal = commonRefusal(error);
    if (!refusal) throw error;
    return refusal;
  }
};
