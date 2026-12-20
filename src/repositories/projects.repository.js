import { supabase } from '../config/supabase.js';

function escapeSearchTerm(term) {
  return term
    .replace(/[,()]/g, ' ')
    .replace(/[%_\\]/g, (ch) => `\\${ch}`)
    .trim();
}

export const projectsRepository = {
  /**
   * Lists projects with optional filtering, search, sorting, and pagination.
   */
  async findAll({
    clientId,
    status,
    search,
    sortBy = 'created_at',
    sortOrder = 'desc',
    from = 0,
    to = 9
  }) {
    let query = supabase.from('projects').select('*', { count: 'exact' });

    if (clientId) {
      query = query.eq('client_id', clientId);
    }

    if (status) {
      query = query.eq('status', status);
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
   * Finds a single project by UUID.
   */
  async findById(id) {
    const { data, error } = await supabase
      .from('projects')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  /**
   * Creates a new project record (progress_percentage is always initialized to 0).
   */
  async create(projectData) {
    const { data, error } = await supabase
      .from('projects')
      .insert({
        ...projectData,
        progress_percentage: 0
      })
      .select('*')
      .single();

    if (error) throw error;
    return data;
  },

  /**
   * Updates an existing project by UUID.
   */
  async update(id, updates) {
    const { data, error } = await supabase
      .from('projects')
      .update(updates)
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  /**
   * Deletes a project by UUID.
   */
  async deleteById(id) {
    const { data, error } = await supabase
      .from('projects')
      .delete()
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  /**
   * Updates a project's calculated progress percentage.
   */
  async updateProgress(id, progressPercentage) {
    const { data, error } = await supabase
      .from('projects')
      .update({ progress_percentage: progressPercentage })
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error) throw error;
    return data;
  }
};
