import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('user_weakness_comments')
@Index(['userId', 'commentDate'], { unique: true })
export class UserWeaknessComment {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  userId: number;

  @Column({ type: 'date' })
  commentDate: string;

  @Column({ type: 'varchar', length: 64 })
  inputHash: string;

  /** 같은 날 해시가 달라 다시 만든 횟수. 처음 생성은 0이고 재생성만 센다. */
  @Column({ type: 'int', default: 0 })
  regenerationCount: number;

  @Column({ type: 'text' })
  comment: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
