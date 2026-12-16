import {
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

function isShortText(value: unknown): value is string {
  return (
    typeof value === 'string' && value.trim().length > 0 && value.length <= 2000
  );
}

@ValidatorConstraint({ name: 'answerValue', async: false })
export class AnswerValueConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (isShortText(value)) return true;
    if (!Array.isArray(value) || value.length < 1 || value.length > 8) {
      return false;
    }
    return value.every((item) => isShortText(item));
  }

  defaultMessage(): string {
    return '정답은 비어 있지 않은 문자열 또는 문자열 배열이어야 합니다.';
  }
}

@ValidatorConstraint({ name: 'selectedValue', async: false })
export class SelectedValueConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (value == null) return true;
    if (typeof value === 'string') return value.length <= 2000;
    if (!Array.isArray(value) || value.length > 8) return false;
    return value.every(
      (item) => typeof item === 'string' && item.length <= 2000,
    );
  }

  defaultMessage(): string {
    return '선택 답은 문자열 또는 문자열 배열이어야 합니다.';
  }
}
