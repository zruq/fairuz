import { describe, expect, it } from 'vite-plus/test';
import { cameFrom } from './resources/came-from.ts';

const HOME = { home: '/home/amina', user: 'amina' };

describe('where a file came from', () => {
  it.each([
    ['/home/amina/Uni/Semester 2/Exams/scan_012.pdf', 'Uni/Semester 2/Exams/scan_012.pdf'],
    ['/home/amina/a/b/c/d/deep.pdf', 'b/c/d/deep.pdf'],
    ['/home/amina/top.pdf', 'top.pdf'],
    ['/home/someone-else/Course/x.pdf', 'Course/x.pdf'],
    ['/run/media/amina/USB/Course/x.pdf', 'USB/Course/x.pdf'],
    ['/mnt/c/Users/Amina/Course/x.pdf', 'Course/x.pdf'],
    ['C:\\Users\\Amina\\Course\\x.pdf', 'Course/x.pdf'],
    // Someone's home on another disk, in a backup, or in a zip of one.
    ['/mnt/data/home/jane/Course/x.pdf', 'Course/x.pdf'],
    ['/mnt/backup/Users/Jane Doe/Course/x.pdf', 'Course/x.pdf'],
    ['/run/media/amina/disk/home/jane/x.pdf', 'x.pdf'],
    ['/home/amina/Backups/home/jane/Course/x.pdf', 'Course/x.pdf'],
    ['/var/home/jane/Course/x.pdf', 'Course/x.pdf'],
    ['old/home/jane/Course/x.pdf', 'Course/x.pdf'],
    // From a folder or a zip: it has no start of a path to take off.
    ['Semester 2/Exams/scan.jpg', 'Semester 2/Exams/scan.jpg'],
    ['media/photos/scan.jpg', 'media/photos/scan.jpg'],
    ['محاضرات/درس ١.pdf', 'محاضرات/درس ١.pdf'],
  ])('keeps the folders of %s and not the start of its path', (path, kept) => {
    expect(cameFrom(path, HOME)).toBe(kept);
  });

  it('never keeps the name of the user', () => {
    for (const path of ['/data/backup/amina/Course/x.pdf', 'D:\\Backup\\Amina\\Course\\x.pdf']) {
      expect(cameFrom(path, HOME)).toBe('Course/x.pdf');
    }
  });

  it('is nothing without a name', () => {
    expect(cameFrom('/', HOME)).toBeNull();
  });
});
