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
	private static readonly PREFIX = "[PicButler]";

	static setLogLevel(level: LogLevel): void {
		this.logLevel = level;
	}

	static debug(message: string, ...args: unknown[]): void {
		if (this.logLevel <= LogLevel.DEBUG) {
			console.debug(this.PREFIX, message, ...args);
		}
	}

	static info(message: string, ...args: unknown[]): void {
		if (this.logLevel <= LogLevel.INFO) {
			console.debug(this.PREFIX, message, ...args);
		}
	}

	static warn(message: string, ...args: unknown[]): void {
		if (this.logLevel <= LogLevel.WARN) {
			console.warn(this.PREFIX, message, ...args);
		}
	}

	static error(message: string, error?: unknown, ...args: unknown[]): void {
		if (this.logLevel <= LogLevel.ERROR) {
			if (error instanceof Error) {
				console.error(this.PREFIX, message, error.message, error.stack, ...args);
			} else if (error) {
				console.error(this.PREFIX, message, error, ...args);
			} else {
				console.error(this.PREFIX, message, ...args);
			}
		}
	}
}
