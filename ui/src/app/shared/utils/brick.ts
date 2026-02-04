import {SetBrick, SetStatus} from '@core/api';

export class BrickUtils {
  /**
   * Checks if a brick has a valid main_id
   * @param brick The brick object containing the main_id
   * @returns True if the brick has a valid main_id, false otherwise
   */
  static hasMainID(
    brick: SetBrick | undefined
  ): boolean {
    if (!brick) {
      return false;
    }
    const id = brick.main_id;
    return typeof id === 'string' && id.trim().length > 0;
  }

  /**
   * Checks if a brick has IDs
   * @param brick The brick object containing IDs
   * @returns True if the brick has IDs, false otherwise
   */
  static hasIds(
    brick: SetBrick | undefined
  ): boolean {
    if (!brick || !Array.isArray(brick.ids)) {
      return false;
    }
    return brick.ids.some(id => id != null && id.trim().length > 0);
  }

  /**
   * Retrieves the first valid ID from the brick's ids array.
   * @param brick The brick object containing IDs
   * @returns The first valid ID as a string, or undefined if no valid IDs are found
   */
  static getFirstID(
    brick: SetBrick | undefined
  ): string | undefined {
    if (!brick || !Array.isArray(brick.ids)) {
      return undefined
    }
    const first = brick.ids!.find(id => id != null && id.trim().length > 0);
    return first ? first.trim() : undefined;
  }

  /**
   * Retrieves the primary ID of a brick.
   * It first checks for a valid main_id; if not present, it falls back to the first ID in the ids array.
   * @param brick The brick object containing IDs
   * @returns The primary ID as a string, or undefined if no IDs are available
   */
  static getID(
    brick: SetBrick | undefined
  ): string | undefined {
    if (!brick) {
      return undefined;
    }
    if (this.hasMainID(brick)) {
      return brick.main_id!.trim();
    }
    if (this.hasIds(brick)) {
      return this.getFirstID(brick);
    }
    return undefined;
  }

  /**
   * Retrieves the primary ID of a brick for display purposes.
   * It first checks for a valid main_id; if not present, it falls back to the first ID in the ids array.
   * If no IDs are available, it returns an empty string.
   * @param brick The brick object containing IDs
   * @returns The primary ID as a string, or an empty string if no IDs are available
   */
  static formatIdsForDisplay(
    brick: SetBrick | undefined
  ): string {
    if (!brick) {
      return ""
    }
    if (this.hasMainID(brick)) {
      return brick.main_id!.trim();
    }
    if (this.hasIds(brick)) {
      const filtered = brick.ids!.filter(id => id != null && id.trim().length > 0);
      return filtered.map(id => id.trim()).join(', ');
    }
    return "";
  }

  /**
   * Get the severity level for a brick status
   * @param brick The brick object
   * @returns The severity level as a string
   */
  static getStatusSeverity(
    brick?: SetBrick
  ) {
    switch (brick?.status) {
      case SetStatus.StatusAvailable:
        return 'success';
      case SetStatus.StatusOutOfStock:
        return 'warning';
      default:
        break;
    }
    return 'danger';
  }

  /**
   * Get the translation key for a brick status label
   * @param brick The brick object
   * @returns The translation key as a string
   */
  static getStatusLabel(
    brick?: SetBrick
  ): string {
    switch (brick?.status) {
      case SetStatus.StatusAvailable:
        return 'shared.brick.status.available';
      case SetStatus.StatusOutOfStock:
        return 'shared.brick.status.out-of-stock';
      default:
        break;
    }
    return 'shared.brick.status.unknown';
  }


}
