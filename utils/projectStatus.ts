// A project's status, worked out the same way the owner web portal does
// (real-estate-apis lib/portal/projects.ts `statusOf`), so both always agree.
// Projects store two fields: `projectType` (ongoing / upcoming / completed, set
// from the portal) and `isCompleted` (the app's complete / reopen toggle).

export type ProjectStatus = 'ongoing' | 'upcoming' | 'completed';

export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
    ongoing: 'In progress',
    upcoming: 'Upcoming',
    completed: 'Completed',
};

export const projectStatus = (p: { isCompleted?: boolean; projectType?: string }): ProjectStatus => {
    if (p.isCompleted) return 'completed';
    return p.projectType === 'upcoming' || p.projectType === 'completed' ? p.projectType : 'ongoing';
};
