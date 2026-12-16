import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('review_schedules')
@Index(['userId', 'questionId'], { unique: true })
export class ReviewSchedule {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  userId: number;

  @Column({ type: 'varchar', length: 64 })
  questionId: string;

  /** 지금 잡혀 있는 간격. 1이면 다음 정답 때 3일로 올라간다. */
  @Column({ type: 'int', default: 1 })
  intervalDays: number;

  @Index()
  @Column({ type: 'datetime', nullable: true })
  nextReviewAt: Date | null;

  @Column({ type: 'boolean', default: false })
  graduated: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
