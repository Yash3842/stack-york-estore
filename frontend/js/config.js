// Where the REST API lives. Same origin when the backend serves the frontend
// (npm start / Docker). Change this if the frontend is hosted separately.
window.APP_CONFIG = {
  API_BASE: window.location.port === '5500' ? 'http://localhost:5050/api' : '/api',
  STORE_NAME: 'Stack@York',
};
