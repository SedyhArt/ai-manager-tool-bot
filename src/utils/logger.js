const pino = require('pino');
const config = require('../config');

const transport = pino.transport({
  target: 'pino-pretty',
  options: {
    colorize: true,
    translateTime: 'SYS:yyyy-mm-dd HH:MM:ss',
    ignore: 'pid,hostname',
  },
});

const logger = pino({ level: config.logLevel }, transport);

module.exports = logger;
