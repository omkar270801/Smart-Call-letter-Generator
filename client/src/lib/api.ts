import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      if (!window.location.pathname.includes('/login')) {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export default api;

export const authApi = {
  login: (email: string, password: string) =>
    api.post('/auth/login', { email, password }),
  me: () => api.get('/auth/me'),
};

export const lettersApi = {
  getAll: (params?: Record<string, string>) => api.get('/letters', { params }),
  getById: (id: string) => api.get(`/letters/${id}`),
  create: (data: unknown) => api.post('/letters', data),
  update: (id: string, data: unknown) => api.put(`/letters/${id}`, data),
  duplicate: (id: string) => api.post(`/letters/${id}/duplicate`),
  delete: (id: string) => api.delete(`/letters/${id}`),
  uploadPhoto: (file: File) => {
    const formData = new FormData();
    formData.append('photo', file);
    return api.post('/letters/upload-photo', formData);
  },
  generateByApplications: (applicationNumbers: string[], template?: unknown) =>
    api.post('/letters/generate-by-applications', { applicationNumbers, template }),
};

export const candidatesApi = {
  getAll: (params?: Record<string, string>) => api.get('/candidates', { params }),
  create: (data: unknown) => api.post('/candidates', data),
  update: (id: string, data: unknown) => api.put(`/candidates/${id}`, data),
  bulkUpload: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return api.post('/candidates/bulk-upload', formData);
  },
  bulkGenerate: (file: File, template: unknown) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('template', JSON.stringify(template));
    return api.post('/candidates/bulk-generate', formData);
  },
};

export const emailApi = {
  send: (data: { to: string; subject: string; html: string; pdfBase64?: string }) =>
    api.post('/email/send', data),
};
