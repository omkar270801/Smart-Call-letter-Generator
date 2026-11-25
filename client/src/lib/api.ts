import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
});

api.interceptors.request.use((config) => {
  const token = sessionStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      sessionStorage.removeItem('token');
      if (!window.location.pathname.includes('/login')) {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export default api;

export interface SendEmailRequest {
  to: string;
  subject: string;
  html?: string;
  text?: string;
  letterId?: string;
  applicationNumber?: string;
  syllabus?: File[];
}

export const authApi = {
  getCaptcha: (replaceCaptchaId?: string) =>
    api.get('/auth/captcha', {
      params: replaceCaptchaId ? { replaceCaptchaId } : undefined,
    }),
  login: (email: string, password: string, captchaId: string, captchaCode: string) =>
    api.post('/auth/login', { email, password, captchaId, captchaCode }),
  me: () => api.get('/auth/me'),
  getDatabaseSummary: () => api.get('/auth/database-summary'),
  cleanupDatabase: (selection: { candidates: boolean; callLetters: boolean; templates: boolean }) =>
    api.delete('/auth/cleanup-database', { data: selection }),
};

export const lettersApi = {
  getAll: (params?: Record<string, string>) => api.get('/letters', { params }),
  getById: (id: string) => api.get(`/letters/${id}`),
  create: (data: unknown) => api.post('/letters', data),
  update: (id: string, data: unknown) => api.put(`/letters/${id}`, data),
  duplicate: (id: string) => api.post(`/letters/${id}/duplicate`),
  delete: (id: string) => api.delete(`/letters/${id}`),
  deleteAllByStatus: (status: 'draft' | 'generated') => api.delete('/letters', { params: { status } }),
  downloadPdf: (id: string) => api.get(`/letters/${id}/pdf`, { responseType: 'blob' }),
  downloadCandidatePdf: (applicationNumber: string) => api.get(`/letters/candidate/${encodeURIComponent(applicationNumber)}/pdf`, { responseType: 'blob' }),
  downloadAllCandidatePdfs: (applicationNumbers: string[]) =>
    api.post('/letters/candidate-pdfs/download-all', { applicationNumbers }, { responseType: 'blob' }),
  downloadDocx: (id: string) => api.get(`/letters/${id}/docx`, { responseType: 'blob' }),
  uploadPhoto: (file: File) => {
    const formData = new FormData();
    formData.append('photo', file);
    return api.post('/letters/upload-photo', formData);
  },
  generateByApplications: (applicationNumbers: string[], templateId: string) =>
    api.post('/letters/generate-by-applications', { applicationNumbers, templateId }),
};

export const candidatesApi = {
  getAll: (params?: Record<string, string>) => api.get('/candidates', { params }),
  getPositionSummary: (position: string) => api.get('/candidates/position-summary', { params: { position } }),
  create: (data: unknown) => api.post('/candidates', data),
  update: (id: string, data: unknown) => api.put(`/candidates/${id}`, data),
  delete: (id: string) => api.delete(`/candidates/${id}`),
  deleteAll: () => api.delete('/candidates'),
  deleteByPosition: (position: string) => api.delete('/candidates/by-position', { params: { position } }),
  bulkUpload: (file: File, positionOverride?: string) => {
    const formData = new FormData();
    formData.append('file', file);
    if (positionOverride?.trim()) formData.append('positionOverride', positionOverride.trim());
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
  getSender: () => api.get<{ sender: string | null }>('/email/sender'),
  send: (data: SendEmailRequest) => {
    const formData = new FormData();
    formData.append('to', data.to);
    formData.append('subject', data.subject);
    if (data.html !== undefined) formData.append('html', data.html);
    if (data.text !== undefined) formData.append('text', data.text);
    if (data.letterId) formData.append('letterId', data.letterId);
    if (data.applicationNumber) formData.append('applicationNumber', data.applicationNumber);
    if (data.syllabus && data.syllabus.length > 0) {
      data.syllabus.forEach((file) => formData.append('syllabus', file));
    }
    return api.post('/email/send', formData);
  },
  sendAll: (data: { subject: string; html?: string; text?: string; applicationNumbers: string[]; syllabus?: File[]; resendAll?: boolean }) => {
    const formData = new FormData();
    formData.append('subject', data.subject);
    if (data.html !== undefined) formData.append('html', data.html);
    if (data.text !== undefined) formData.append('text', data.text);
    formData.append('applicationNumbers', JSON.stringify(data.applicationNumbers));
    if (data.resendAll) formData.append('resendAll', 'true');
    if (data.syllabus && data.syllabus.length > 0) {
      data.syllabus.forEach((file) => formData.append('syllabus', file));
    }
    return api.post('/email/send-all', formData);
  },
};

export const templatesApi = {
  getAll: () => api.get('/templates'),
  create: (name: string, config: unknown, details: Record<string, unknown> = {}) => api.post('/templates', { name, config, ...details }),
  update: (id: string, data: Record<string, unknown>) => api.put(`/templates/${id}`, data),
  importWord: (file: File) => { const form = new FormData(); form.append('document', file); return api.post('/templates/word/import', form); },
  previewWord: (data: { documentPath: string; fieldMapping: Record<string, string>; templateData?: Record<string, unknown> }) => api.post('/templates/word/preview', data, { responseType: 'blob' }),
  downloadWord: (id: string) => api.get(`/templates/${id}/word/download`, { responseType: 'blob' }),
  duplicate: (id: string) => api.post(`/templates/${id}/duplicate`),
  delete: (id: string) => api.delete(`/templates/${id}`),
};
