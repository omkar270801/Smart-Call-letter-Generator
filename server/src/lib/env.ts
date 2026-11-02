import dotenv from 'dotenv';
import path from 'path';

// Resolve from this module so both `server/src` development and `server/dist`
// production runs load the same server/.env file, regardless of cwd.
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
