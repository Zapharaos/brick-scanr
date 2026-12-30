import {SetExternal, UtilsStatus} from '@core/api';

export class SetUtils {

  /**
   * Get the severity level for a set status
   * @param set The set object
   * @returns The severity level as a string
   */
  static getStatusSeverity(
    set?: SetExternal
  ): 'success' | 'warn' | 'danger' | 'secondary' {
    switch (set?.status) {
      case UtilsStatus.StatusAvailable:
        return 'success';
      case UtilsStatus.StatusBackorder:
      case UtilsStatus.StatusOutOfStock:
        return 'warn';
      case UtilsStatus.StatusRetired:
        return 'danger';
      default:
        return 'secondary';
    }
  }

  /**
   * Get the translation key for a set status label
   * @param set The set object
   * @returns The translation key as a string
   */
  static getStatusLabelKey(
    set?: SetExternal
  ): string {
    switch (set?.status) {
      case UtilsStatus.StatusAvailable:
        return 'set.status.available';
      case UtilsStatus.StatusBackorder:
        return 'set.status.backorder';
      case UtilsStatus.StatusOutOfStock:
        return 'set.status.out-of-stock';
      case UtilsStatus.StatusRetired:
        return 'set.status.retired';
      default:
        return 'set.status.unknown';
    }
  }

  /**
   * Check if a set has any bricks
   * @param set The set object
   * @returns True if the set has bricks, false otherwise
   */
  static hasBricks(
    set?: SetExternal
  ): boolean {
    return !!set?.bricks && set.bricks.length > 0;
  }
}
