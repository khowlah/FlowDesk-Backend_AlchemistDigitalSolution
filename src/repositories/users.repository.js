import { supabase } from '../config/supabase.js';

export const SAFE_USER_COLUMNS = 'id, full_name, email, role, created_at, updated_at';

export const usersRepository = {
  /**
   * Finds a user by email including password_hash (for authentication only).
   * @param {string} email
   */
  async findByEmailWithPassword(email) {
    const normalizedEmail = email.trim().toLowerCase();
    const { data, error } = await supabase
      .from('users')
      .select('id, full_name, email, password_hash, role, created_at, updated_at')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  /**
   * Finds a user by ID without returning password_hash.
   * @param {string} id
   */
  async findSafeUserById(id) {
    const { data, error } = await supabase
      .from('users')
      .select(SAFE_USER_COLUMNS)
      .eq('id', id)
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  /**
   * Creates a new user record and returns safe user fields.
   * @param {{ full_name: string, email: string, password_hash: string, role: string }} userData
   */
  async create(userData) {
    const { data, error } = await supabase
      .from('users')
      .insert({
        full_name: userData.full_name.trim(),
        email: userData.email.trim().toLowerCase(),
        password_hash: userData.password_hash,
        role: userData.role
      })
      .select(SAFE_USER_COLUMNS)
      .single();

    if (error) throw error;
    return data;
  }
};
