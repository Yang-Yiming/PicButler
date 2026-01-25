/**
 * Logging utility for PicButler plugin
 */

export enum LogLevel {
	DEBUG = 0,
	INFO = 1,
	WARN = 2,
	ERROR = 3,
	NONE = 4,
}

export class Logger {
	private static logLevel: LogLevel = LogLevel.INFO;

	static setLogLevel(level: LogLevel): void {
		this.logLevel = level;
	}

	static debug(message: string, ...args: any[]): void {
		if (this.logLevel <= LogLevel.DEBUG) {
			console.debug(`[PicButler] ${message}`, ...args);
		}
	}

	static info(message: string, ...args: any[]): void {
		if (this.logLevel <= LogLevel.INFO) {
			console.info(`[PicButler] ${message}`, ...args);
		}
	}

	static warn(message: string, ...args: any[]): void {
		if (this.logLevel <= LogLevel.WARN) {
			console.warn(`[PicButler] ${message}`, ...args);
		}
	}

	static error(message: string, error?: Error | unknown, ...args: any[]): void {
		if (this.logLevel <= LogLevel.ERROR) {
			if (error instanceof Error) {
				console.error(`[PicButler] ${message}`, error.message, error.stack, ...args);
			} else if (error) {
				console.error(`[PicButler] ${message}`, error, ...args);
			} else {
				console.error(`[PicButler] ${message}`, ...args);
			}
		}
	}
}
