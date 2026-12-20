import { supabase } from '../config/supabase.js';
import { TASK_STATUSES } from '../constants/statuses.js';

const COMMENT_SELECT_WITH_AUTHOR =
  'id, task_id, author_id, content, created_at, author:users!author_id(id, full_name, email, role)';

function escapeSearchTerm(term) {
  return term
    .replace(/[,()]/g, ' ')
    .replace(/[%_\\]/g, (ch) => `\\${ch}`)
    .trim();
}

function sanitizeComment(comment) {
  if (!comment) return null;
  if (comment.author && typeof comment.author === 'object') {
    const { password_hash: _removed, ...safeAuthor } = comment.author;
    return { ...comment, author: safeAuthor };
  }
  return comment;
}

/**
 * Recalculates and persists `projects.progress_percentage` based on task completion.
 * @param {string} projectId
 * @returns {Promise<number>}
 */
export async function recalculateProjectProgress(projectId) {
  const { data: tasks, error: fetchError } = await supabase
    .from('tasks')
    .select('status')
    .eq('project_id', projectId);

  if (fetchError) throw fetchError;

  const taskList = tasks ?? [];
  const total = taskList.length;
  const completed = taskList.filter((task) => task.status === TASK_STATUSES.COMPLETED).length;
  const progressPercentage = total === 0 ? 0 : Number(((completed / total) * 100).toFixed(2));

  const { error: updateError } = await supabase
    .from('projects')
    .update({ progress_percentage: progressPercentage })
    .eq('id', projectId)
    .select('id, progress_percentage')
    .maybeSingle();

  if (updateError) throw updateError;

  return progressPercentage;
}

export const tasksRepository = {
  /**
   * Lists tasks belonging to a specific project with filtering, search, sorting, and pagination.
   */
  async findByProjectId(
    projectId,
    {
      status,
      priority,
      assigneeId,
      search,
      sortBy = 'created_at',
      sortOrder = 'desc',
      from = 0,
      to = 9
    }
  ) {
    let query = supabase
      .from('tasks')
      .select('*', { count: 'exact' })
      .eq('project_id', projectId);

    if (status) {
      query = query.eq('status', status);
    }

    if (priority) {
      query = query.eq('priority', priority);
    }

    if (assigneeId) {
      query = query.eq('assignee_id', assigneeId);
    }

    if (search && search.trim()) {
      const escaped = escapeSearchTerm(search);
      if (escaped) {
        query = query.or(`title.ilike.%${escaped}%,description.ilike.%${escaped}%`);
      }
    }

    query = query.order(sortBy, { ascending: sortOrder === 'asc' }).range(from, to);

    const { data, count, error } = await query;
    if (error) throw error;

    return {
      items: data ?? [],
      total: count ?? 0
    };
  },

  /**
   * Finds a single task by UUID.
   */
  async findById(id) {
    const { data, error } = await supabase
      .from('tasks')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  /**
   * Creates a new task record.
   */
  async create(taskData) {
    const { data, error } = await supabase
      .from('tasks')
      .insert(taskData)
      .select('*')
      .single();

    if (error) throw error;
    return data;
  },

  /**
   * Updates an existing task by UUID.
   */
  async update(id, updates) {
    const { data, error } = await supabase
      .from('tasks')
      .update(updates)
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  /**
   * Deletes a task by UUID.
   */
  async deleteById(id) {
    const { data, error } = await supabase
      .from('tasks')
      .delete()
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  recalculateProjectProgress,

  /**
   * Lists comments for a task with safe author info and pagination.
   */
  async findCommentsByTaskId(taskId, { from = 0, to = 9 }) {
    const { data, count, error } = await supabase
      .from('task_comments')
      .select(COMMENT_SELECT_WITH_AUTHOR, { count: 'exact' })
      .eq('task_id', taskId)
      .order('created_at', { ascending: true })
      .range(from, to);

    if (error) throw error;

    return {
      items: (data ?? []).map(sanitizeComment),
      total: count ?? 0
    };
  },

  /**
   * Creates a new comment on a task and returns it with safe author info.
   */
  async createComment(commentData) {
    const { data, error } = await supabase
      .from('task_comments')
      .insert(commentData)
      .select(COMMENT_SELECT_WITH_AUTHOR)
      .single();

    if (error) throw error;
    return sanitizeComment(data);
  }
};
